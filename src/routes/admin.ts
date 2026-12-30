import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { Category } from '../models/Category.js';
import { Order } from '../models/Orders.js';
import { Product } from '../models/Product.js';
import { Store } from '../models/Store.js';
import { Transaction } from '../models/Transactions.js';
import { User } from '../models/Users.js';
import { orderStats } from '../services/stats.js';
import {
  HttpError,
  idParam,
  objectId,
  pageQuery,
  paginated,
} from '../utils/http.js';

const router = Router();
router.use(requireAuth('admin'));

router.get('/stats', async (_req, res) => {
  const [users, stores, products, orders] = await Promise.all([
    User.aggregate<{ _id: string; count: number }>([
      { $group: { _id: '$role', count: { $sum: 1 } } },
    ]),
    Store.countDocuments(),
    Product.countDocuments(),
    orderStats({}),
  ]);
  const count = (role: string) => users.find((u) => u._id === role)?.count ?? 0;

  res.json({
    ...orders,
    totalCustomers: count('customer'),
    totalManagers: count('manager'),
    totalStores: stores,
    totalProducts: products,
  });
});

router.get('/users', async (req, res) => {
  const query = pageQuery
    .extend({ role: z.enum(['customer', 'manager']) })
    .parse(req.query);
  const filter = { role: query.role };
  const [items, total] = await Promise.all([
    User.find(filter)
      .sort({ createdAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit),
    User.countDocuments(filter),
  ]);
  res.json(paginated(items, total, query.page, query.limit));
});

router.get('/managers', async (_req, res) => {
  res.json(
    await User.find({ role: 'manager' }, 'name email isActive').sort({
      name: 1,
    }),
  );
});

router.patch('/users/:id', async (req, res) => {
  const { isActive } = z.object({ isActive: z.boolean() }).parse(req.body);
  const user = await User.findOneAndUpdate(
    { _id: idParam(req.params.id), role: { $ne: 'admin' } },
    { isActive },
    { new: true },
  );
  if (!user) throw new HttpError(404, 'User not found');
  if (!isActive) {
    // Revoke BetterAuth sessions so a deactivated account is signed out everywhere.
    await mongoose.connection
      .collection('session')
      .deleteMany({ userId: user._id });
  }
  res.json(user);
});

const storeBody = z.object({
  name: z.string().trim().min(2),
  description: z.string().trim().max(500),
  address: z.string().trim().min(5),
  phone: z.string().trim().max(20),
  image: z.union([z.url({ protocol: /^https?$/ }), z.literal('')]),
  manager: z.union([objectId, z.literal('')]),
  isActive: z.boolean(),
});

async function parseStore(body: unknown, storeId?: string) {
  const { manager, ...data } = storeBody.parse(body);
  if (manager) {
    if (!(await User.exists({ _id: manager, role: 'manager' }))) {
      throw new HttpError(400, 'Choose a valid store manager');
    }
    if (await Store.exists({ manager, _id: { $ne: storeId } })) {
      throw new HttpError(409, 'That manager already has a store');
    }
  }
  return { data, manager };
}

router.get('/stores', async (_req, res) => {
  res.json(
    await Store.find().sort({ name: 1 }).populate('manager', 'name email'),
  );
});

router.post('/stores', async (req, res) => {
  const { data, manager } = await parseStore(req.body);
  res
    .status(201)
    .json(await Store.create({ ...data, ...(manager && { manager }) }));
});

router.put('/stores/:id', async (req, res) => {
  const id = idParam(req.params.id);
  const { data, manager } = await parseStore(req.body, id);
  const store = await Store.findByIdAndUpdate(
    id,
    manager
      ? { $set: { ...data, manager } }
      : { $set: data, $unset: { manager: 1 } },
    { new: true },
  );
  if (!store) throw new HttpError(404, 'Store not found');
  res.json(store);
});

router.delete('/stores/:id', async (req, res) => {
  const id = idParam(req.params.id);
  if (
    (await Product.exists({ store: id })) ||
    (await Order.exists({ store: id }))
  ) {
    throw new HttpError(
      409,
      'This store has products or orders. Deactivate it instead',
    );
  }
  await Store.findByIdAndDelete(id);
  res.status(204).end();
});

const categoryBody = z.object({
  name: z.string().trim().min(2).max(40),
  image: z.union([
    z.url({ protocol: /^https?$/ }),
    z.string().regex(/^\/\S+$/, 'Upload a category image'),
  ]),
});

router.post('/categories', async (req, res) => {
  res.status(201).json(await Category.create(categoryBody.parse(req.body)));
});

router.put('/categories/:id', async (req, res) => {
  const category = await Category.findByIdAndUpdate(
    idParam(req.params.id),
    categoryBody.parse(req.body),
    { new: true },
  );
  if (!category) throw new HttpError(404, 'Category not found');
  res.json(category);
});

router.delete('/categories/:id', async (req, res) => {
  const id = idParam(req.params.id);
  if (await Product.exists({ category: id })) {
    throw new HttpError(409, 'Products still use this category');
  }
  await Category.findByIdAndDelete(id);
  res.status(204).end();
});

router.get('/products', async (req, res) => {
  const { page, limit } = pageQuery.parse(req.query);
  const [items, total] = await Promise.all([
    Product.find()
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('category', 'name')
      .populate('store', 'name'),
    Product.countDocuments(),
  ]);
  res.json(paginated(items, total, page, limit));
});

router.delete('/products/:id', async (req, res) => {
  await Product.findByIdAndDelete(idParam(req.params.id));
  res.status(204).end();
});

router.get('/orders', async (req, res) => {
  const { page, limit } = pageQuery.parse(req.query);
  const [items, total] = await Promise.all([
    Order.find()
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('customer', 'name')
      .populate('store', 'name'),
    Order.countDocuments(),
  ]);
  res.json(paginated(items, total, page, limit));
});

router.get('/transactions', async (req, res) => {
  const query = pageQuery
    .extend({ status: z.enum(['Paid', 'Unpaid']).optional() })
    .parse(req.query);
  const filter = query.status ? { status: query.status } : {};
  const [items, total] = await Promise.all([
    Transaction.find(filter)
      .sort({ createdAt: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .populate('customer', 'name email')
      .populate('orders', 'orderNumber'),
    Transaction.countDocuments(filter),
  ]);
  res.json(paginated(items, total, query.page, query.limit));
});

export default router;
