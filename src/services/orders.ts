import { randomBytes } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { Cart } from '../models/Cart.js';
import {
  Order,
  type OrderStatus,
  type PaymentMethod,
} from '../models/Orders.js';
import { Product } from '../models/Product.js';
import { Transaction } from '../models/Transactions.js';
import { HttpError } from '../utils/http.js';
import { loadCart } from './cart.js';
import {
  abandonCheckout,
  createCheckout,
  releaseTransaction,
  restock,
} from './payments.js';
import { stripe } from './stripe.js';

/** Which statuses a store manager may move an order to. */
export const NEXT_STATUSES: Record<OrderStatus, OrderStatus[]> = {
  Pending: ['Confirmed', 'Cancelled'],
  Confirmed: ['Processing', 'Cancelled'],
  Processing: ['Ready for Delivery', 'Cancelled'],
  'Ready for Delivery': ['Out for Delivery', 'Cancelled'],
  'Out for Delivery': ['Delivered', 'Cancelled'],
  Delivered: [],
  Cancelled: [],
};

export const CUSTOMER_CANCELLABLE: OrderStatus[] = ['Pending', 'Confirmed'];

const code = (prefix: string) =>
  `${prefix}-${randomBytes(5).toString('hex').toUpperCase()}`;

interface Delivery {
  customerName: string;
  contactNumber: string;
  deliveryAddress: string;
}

export async function placeOrder(
  customer: { id: string; email: string },
  delivery: Delivery,
  method: PaymentMethod,
) {
  let tranId = '';
  let checkoutLines: { name: string; unitPrice: number; quantity: number }[] =
    [];
  let orderNumbers: string[] = [];

  // An earlier unfinished card checkout would still be holding stock, so close it first.
  const unfinished = await Transaction.find({
    customer: customer.id,
    method: 'Stripe',
    status: 'Unpaid',
    gatewayStatus: 'pending',
  });
  for (const transaction of unfinished)
    await abandonCheckout(transaction.tranId);

  // Reserving stock and creating the orders succeed or fail together.
  await mongoose.connection.transaction(async (session) => {
    const cart = await loadCart(customer.id, session);
    if (!cart.items.length) throw new HttpError(400, 'Your cart is empty');

    for (const item of cart.items) {
      const result = await Product.updateOne(
        { _id: item.productId, stock: { $gte: item.quantity } },
        { $inc: { stock: -item.quantity } },
        { session },
      );
      if (!result.modifiedCount) {
        throw new HttpError(
          409,
          `Only ${item.stock} of "${item.name}" left. Update your cart`,
        );
      }
    }

    const orders = cart.groups.map((group) => ({
      _id: new Types.ObjectId(),
      orderNumber: code('GB'),
      customer: customer.id,
      store: group.storeId,
      items: group.lines.map((line) => ({
        product: line.productId,
        name: line.name,
        image: line.image,
        unit: line.unit,
        price: line.price,
        finalPrice: line.finalPrice,
        quantity: line.quantity,
      })),
      delivery,
      ...group.totals,
      paymentMethod: method,
    }));
    orderNumbers = orders.map((o) => o.orderNumber);

    // Online payment is one charge for all stores; cash is collected per delivery.
    const batches = method === 'Stripe' ? [orders] : orders.map((o) => [o]);
    for (const batch of batches) {
      tranId = code('TXN');
      const [transaction] = await Transaction.create(
        [
          {
            tranId,
            customer: customer.id,
            orders: batch.map((o) => o._id),
            amount:
              Math.round(batch.reduce((sum, o) => sum + o.total, 0) * 100) /
              100,
            method,
          },
        ],
        { session },
      );
      for (const order of batch) {
        await Order.create([{ ...order, transaction: transaction._id }], {
          session,
        });
      }
    }

    checkoutLines = cart.items.map((i) => ({
      name: `${i.name} (${i.unit})`,
      unitPrice: i.finalPrice,
      quantity: i.quantity,
    }));
    if (cart.summary.deliveryCharge > 0) {
      checkoutLines.push({
        name: 'Delivery',
        unitPrice: cart.summary.deliveryCharge,
        quantity: 1,
      });
    }

    if (method === 'COD') {
      await Cart.updateOne({ user: customer.id }, { items: [] }, { session });
    }
  });

  if (method === 'COD') return { orderNumbers, checkoutUrl: null };

  try {
    const checkoutUrl = await createCheckout(
      tranId,
      customer.email,
      checkoutLines,
    );
    return { orderNumbers, checkoutUrl };
  } catch (error) {
    await releaseTransaction(tranId, 'failed');
    console.error(error);
    throw new HttpError(502, 'Could not start the payment. Please try again');
  }
}

async function findOrder(orderId: string) {
  const order = await Order.findById(orderId);
  if (!order) throw new HttpError(404, 'Order not found');
  return order;
}

/** Cancels one order, returns its stock and refunds it if it was paid by card. */
export async function cancelOrder(orderId: string, allowedFrom: OrderStatus[]) {
  let order = await findOrder(orderId);
  if (!allowedFrom.includes(order.status)) {
    throw new HttpError(
      409,
      `An order that is ${order.status} cannot be cancelled`,
    );
  }

  const transaction = await Transaction.findById(order.transaction);
  if (!transaction) throw new HttpError(500, 'Payment record is missing');

  if (order.paymentMethod === 'Stripe' && order.paymentStatus === 'Unpaid') {
    // Cancels every order in the unfinished checkout.
    await abandonCheckout(transaction.tranId);
    order = await findOrder(orderId);
    if (order.status === 'Cancelled') return order;
  }

  const previous = order.status;
  await mongoose.connection.transaction(async (session) => {
    const result = await Order.updateOne(
      { _id: order._id, status: previous },
      { status: 'Cancelled' },
      { session },
    );
    if (!result.modifiedCount)
      throw new HttpError(409, 'This order just changed. Refresh');
    await restock(order.items, session);
  });

  const current = await Transaction.findById(order.transaction);
  if (order.paymentMethod === 'Stripe' && current?.paymentIntentId) {
    try {
      await stripe.refunds.create(
        {
          payment_intent: current.paymentIntentId,
          amount: Math.round(order.total * 100),
        },
        { idempotencyKey: `refund-${order.id}` },
      );
      await Order.updateOne({ _id: order._id }, { refunded: true });
    } catch (error) {
      console.error(error);
      await mongoose.connection.transaction(async (session) => {
        await Order.updateOne(
          { _id: order._id },
          { status: previous },
          { session },
        );
        await restock(order.items, session, -1);
      });
      throw new HttpError(
        502,
        'The refund failed, so the order was not cancelled',
      );
    }
  }
  return findOrder(orderId);
}

export async function changeOrderStatus(orderId: string, next: OrderStatus) {
  const order = await findOrder(orderId);
  if (!NEXT_STATUSES[order.status].includes(next)) {
    throw new HttpError(409, `Cannot change ${order.status} to ${next}`);
  }
  if (next === 'Cancelled') return cancelOrder(orderId, [order.status]);

  const collectsCash = next === 'Delivered' && order.paymentMethod === 'COD';
  await mongoose.connection.transaction(async (session) => {
    const result = await Order.updateOne(
      { _id: order._id, status: order.status },
      { status: next, ...(collectsCash && { paymentStatus: 'Paid' }) },
      { session },
    );
    if (!result.modifiedCount)
      throw new HttpError(409, 'This order just changed. Refresh');

    if (collectsCash) {
      await Transaction.updateOne(
        { _id: order.transaction },
        { status: 'Paid', gatewayStatus: 'paid', paidAt: new Date() },
        { session },
      );
    }
  });
  return findOrder(orderId);
}
