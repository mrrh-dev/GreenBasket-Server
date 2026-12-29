import mongoose, { type ClientSession } from 'mongoose';
import type Stripe from 'stripe';
import { env } from '../config/env.js';
import { Cart } from '../models/Cart.js';
import { Order } from '../models/Order.js';
import { Product } from '../models/Product.js';
import { Transaction } from '../models/Transaction.js';
import { HttpError } from '../utils/http.js';
import { stripe } from './stripe.js';

export async function restock(
  items: { product: unknown; quantity: number }[],
  session: ClientSession,
  direction: 1 | -1 = 1,
) {
  for (const item of items) {
    await Product.updateOne(
      { _id: item.product },
      { $inc: { stock: item.quantity * direction } },
      { session },
    );
  }
}

interface CheckoutLine {
  name: string;
  unitPrice: number;
  quantity: number;
}

export async function createCheckout(
  tranId: string,
  email: string,
  lines: CheckoutLine[],
) {
  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    customer_email: email,
    line_items: lines.map((line) => ({
      quantity: line.quantity,
      price_data: {
        currency: 'bdt',
        unit_amount: Math.round(line.unitPrice * 100),
        product_data: { name: line.name },
      },
    })),
    metadata: { tranId },
    // Stripe's minimum is 30 minutes. Reserved stock is returned when it expires.
    expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
    success_url: `${env.SERVER_URL}/api/payments/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${env.SERVER_URL}/api/payments/cancel?tran=${tranId}`,
  });

  if (!session.url) throw new HttpError(502, 'Could not start the payment');
  await Transaction.updateOne({ tranId }, { stripeSessionId: session.id });
  return session.url;
}

/** Marks a paid checkout as paid. Safe to call more than once. */
export async function finalizePayment(checkout: Stripe.Checkout.Session) {
  const tranId = checkout.metadata?.tranId;
  if (!tranId || checkout.payment_status !== 'paid') return false;

  await mongoose.connection.transaction(async (session) => {
    const transaction = await Transaction.findOneAndUpdate(
      { tranId, status: 'Unpaid' },
      {
        status: 'Paid',
        gatewayStatus: 'paid',
        paidAt: new Date(),
        paymentIntentId: String(checkout.payment_intent),
      },
      { session, new: true },
    );
    if (!transaction) return;

    await Order.updateMany(
      { transaction: transaction._id },
      { paymentStatus: 'Paid' },
      { session },
    );

    const orders = await Order.find({ transaction: transaction._id }).session(
      session,
    );
    const bought = orders.flatMap((o) => o.items.map((i) => i.product));
    await Cart.updateOne(
      { user: transaction.customer },
      { $pull: { items: { product: { $in: bought } } } },
      { session },
    );
  });
  return true;
}

/** Cancels the orders of an unpaid checkout and returns their stock. */
export async function releaseTransaction(
  tranId: string,
  result: 'failed' | 'cancelled',
) {
  await mongoose.connection.transaction(async (session) => {
    const transaction = await Transaction.findOneAndUpdate(
      { tranId, status: 'Unpaid', gatewayStatus: 'pending' },
      { gatewayStatus: result },
      { session },
    );
    if (!transaction) return;

    const orders = await Order.find({
      transaction: transaction._id,
      status: { $ne: 'Cancelled' },
    }).session(session);

    for (const order of orders) {
      order.status = 'Cancelled';
      await order.save({ session });
      await restock(order.items, session);
    }
  });
}

/**
 * Closes an open checkout. The Stripe session is expired first, so the customer
 * cannot pay for an order that has already been cancelled.
 */
export async function abandonCheckout(tranId: string) {
  const transaction = await Transaction.findOne({ tranId, status: 'Unpaid' });
  if (!transaction) return;

  if (transaction.stripeSessionId) {
    const checkout = await stripe.checkout.sessions.retrieve(
      transaction.stripeSessionId,
    );
    if (checkout.payment_status === 'paid') {
      await finalizePayment(checkout);
      return;
    }
    if (checkout.status === 'open')
      await stripe.checkout.sessions.expire(checkout.id);
  }
  await releaseTransaction(tranId, 'cancelled');
}
