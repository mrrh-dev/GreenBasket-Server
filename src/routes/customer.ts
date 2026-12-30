import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { currentUser, requireAuth } from '../middleware/auth.js';
import { Cart } from '../models/Cart.js';
import { Order, PAYMENT_METHODS } from '../models/Orders.js';
import { Product } from '../models/Product.js';
import { loadCart } from '../services/cart.js';
import { visibleStoreIds } from '../services/catalog.js';
import { syncPendingPayments } from '../services/payments.js';
import {
  CUSTOMER_CANCELLABLE,
  cancelOrder,
  placeOrder,
} from '../services/orders.js';
import {
  HttpError,
  idParam,
  objectId,
  pageQuery,
  paginated,
} from '../utils/http.js';

const router = Router();
const customerOnly = requireAuth('customer');
const quantity = z.number().int().min(1).max(99);

async function setQuantity(userId: string, productId: string, value: number) {
  const product = await Product.findOne({
    _id: productId,
    store: { $in: await visibleStoreIds() },
  });
  if (!product) throw new HttpError(404, 'This product is no longer available');
  if (value > product.stock) {
    throw new HttpError(
      409,
      product.stock
        ? `Only ${product.stock} in stock`
        : 'This product is out of stock',
    );
  }

  const updated = await Cart.updateOne(
    { user: userId, 'items.product': productId },
    { $set: { 'items.$.quantity': value } },
  );
  if (!updated.matchedCount) {
    await Cart.updateOne(
      { user: userId },
      { $push: { items: { product: productId, quantity: value } } },
      { upsert: true },
    );
  }
}

router.get('/cart', customerOnly, async (req, res) => {
  res.json(await loadCart(currentUser(req).id));
});

router.post('/cart', customerOnly, async (req, res) => {
  const body = z
    .object({ productId: objectId, quantity: quantity.default(1) })
    .parse(req.body);
  const userId = currentUser(req).id;
  const cart = await Cart.findOne({ user: userId });
  const existing = cart?.items.find(
    (i) => String(i.product) === body.productId,
  );

  await setQuantity(
    userId,
    body.productId,
    (existing?.quantity ?? 0) + body.quantity,
  );
  res.status(201).json(await loadCart(userId));
});

router.patch('/cart/:productId', customerOnly, async (req, res) => {
  const body = z.object({ quantity }).parse(req.body);
  const userId = currentUser(req).id;
  await setQuantity(userId, idParam(req.params.productId), body.quantity);
  res.json(await loadCart(userId));
});

router.delete('/cart/:productId', customerOnly, async (req, res) => {
  const userId = currentUser(req).id;
  await Cart.updateOne(
    { user: userId },
    { $pull: { items: { product: idParam(req.params.productId) } } },
  );
  res.json(await loadCart(userId));
});

router.post('/orders', customerOnly, async (req, res) => {
  const body = z
    .object({
      customerName: z.string().trim().min(2),
      contactNumber: z
        .string()
        .trim()
        .regex(/^\+?[0-9\s-]{7,18}$/, 'Enter a valid phone number'),
      deliveryAddress: z.string().trim().min(8).max(300),
      paymentMethod: z.enum(PAYMENT_METHODS),
    })
    .parse(req.body);

  const { paymentMethod, ...delivery } = body;
  res
    .status(201)
    .json(await placeOrder(currentUser(req), delivery, paymentMethod));
});

router.get('/orders', customerOnly, async (req, res) => {
  const { page, limit } = pageQuery.parse(req.query);
  await syncPendingPayments(currentUser(req).id);
  const filter = { customer: currentUser(req).id };
  const [items, total] = await Promise.all([
    Order.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('store', 'name'),
    Order.countDocuments(filter),
  ]);
  res.json(paginated(items, total, page, limit));
});

router.patch('/orders/:id/cancel', customerOnly, async (req, res) => {
  const id = idParam(req.params.id);
  if (!(await Order.exists({ _id: id, customer: currentUser(req).id }))) {
    throw new HttpError(404, 'Order not found');
  }
  res.json(await cancelOrder(id, CUSTOMER_CANCELLABLE));
});

router.get('/customer/stats', customerOnly, async (req, res) => {
  await syncPendingPayments(currentUser(req).id);
  const customer = new Types.ObjectId(currentUser(req).id);
  const [result] = await Order.aggregate<{
    byStatus: { _id: string; count: number }[];
  }>([
    { $match: { customer } },
    { $facet: { byStatus: [{ $sortByCount: '$status' }] } },
  ]);

  const count = (status: string) =>
    result.byStatus.find((s) => s._id === status)?.count ?? 0;
  const total = result.byStatus.reduce((sum, s) => sum + s.count, 0);

  res.json({
    totalOrders: total,
    pendingOrders: total - count('Delivered') - count('Cancelled'),
    completedOrders: count('Delivered'),
    cancelledOrders: count('Cancelled'),
    ordersByStatus: result.byStatus.map((s) => ({
      label: s._id,
      value: s.count,
    })),
    recentOrders: await Order.find({ customer })
      .sort({ createdAt: -1 })
      .limit(5)
      .populate('store', 'name'),
  });
});

export default router;
