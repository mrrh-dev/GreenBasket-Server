import { Router, type Request } from 'express';
import { z } from 'zod';
import { currentUser, requireAuth } from '../middleware/auth.js';
import { Category } from '../models/Category.js';
import { ORDER_STATUSES, Order } from '../models/Orders.js';
import { Product } from '../models/Product.js';
import { Store } from '../models/Store.js';
import { changeOrderStatus } from '../services/orders.js';
import { orderStats } from '../services/stats.js';
import {
  HttpError,
  idParam,
  objectId,
  pageQuery,
  paginated,
} from '../utils/http.js';

const router = Router();
router.use(requireAuth('manager'));

const LOW_STOCK = 5;

/** Every manager query is scoped to the store assigned to the signed-in manager. */
async function ownStore(req: Request) {
  const store = await Store.findOne({ manager: currentUser(req).id });
  if (!store)
    throw new HttpError(
      404,
      'No store is assigned to you yet. Ask the administrator',
    );
  return store;
}

// Unpaid card checkouts are not real orders yet.
const PLACED = { $or: [{ paymentMethod: 'COD' }, { paymentStatus: 'Paid' }] };

const money = z.number().min(1).max(1_000_000).multipleOf(0.01);
const productBody = z
  .object({
    name: z.string().trim().min(2).max(100),
    description: z.string().trim().min(10).max(2000),
    image: z.url({ protocol: /^https?$/ }),
    category: objectId,
    unit: z.string().trim().min(1).max(30),
    price: money,
    discountPrice: money.nullish(),
    stock: z.number().int().min(0).max(100_000),
  })
  .refine((p) => p.discountPrice == null || p.discountPrice < p.price, {
    path: ['discountPrice'],
    message: 'Must be lower than the regular price',
  });

async function parseProduct(body: unknown) {
  const data = productBody.parse(body);
  if (!(await Category.exists({ _id: data.category }))) {
    throw new HttpError(400, 'Choose a valid category');
  }
  return { ...data, discountPrice: data.discountPrice ?? undefined };
}

router.get('/store', async (req, res) => {
  res.json(await ownStore(req));
});

router.get('/products', async (req, res) => {
  const { page, limit } = pageQuery.parse(req.query);
  const filter = { store: (await ownStore(req))._id };
  const [items, total] = await Promise.all([
    Product.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('category', 'name'),
    Product.countDocuments(filter),
  ]);
  res.json(paginated(items, total, page, limit));
});

async function ownProduct(req: Request) {
  const store = await ownStore(req);
  const product = await Product.findOne({
    _id: idParam(req.params.id),
    store: store._id,
  });
  if (!product) throw new HttpError(404, 'Product not found in your store');
  return product;
}

router.get('/products/:id', async (req, res) => {
  res.json(await ownProduct(req));
});

router.post('/products', async (req, res) => {
  const store = await ownStore(req);
  const data = await parseProduct(req.body);
  res.status(201).json(await Product.create({ ...data, store: store._id }));
});

router.put('/products/:id', async (req, res) => {
  const product = await ownProduct(req);
  product.set(await parseProduct(req.body));
  res.json(await product.save());
});

router.delete('/products/:id', async (req, res) => {
  const product = await ownProduct(req);
  await product.deleteOne();
  res.status(204).end();
});

router.get('/orders', async (req, res) => {
  const { page, limit } = pageQuery.parse(req.query);
  const filter = { store: (await ownStore(req))._id, ...PLACED };
  const [items, total] = await Promise.all([
    Order.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('customer', 'name'),
    Order.countDocuments(filter),
  ]);
  res.json(paginated(items, total, page, limit));
});

router.patch('/orders/:id/status', async (req, res) => {
  const { status } = z
    .object({ status: z.enum(ORDER_STATUSES) })
    .parse(req.body);
  const store = await ownStore(req);
  const id = idParam(req.params.id);
  if (!(await Order.exists({ _id: id, store: store._id, ...PLACED }))) {
    throw new HttpError(404, 'Order not found in your store');
  }
  res.json(await changeOrderStatus(id, status));
});

router.get('/stats', async (req, res) => {
  const store = await ownStore(req);
  const [[products], orders] = await Promise.all([
    Product.aggregate<{
      total: number;
      available: number;
      low: number;
      out: number;
    }>([
      { $match: { store: store._id } },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          available: { $sum: { $cond: [{ $gt: ['$stock', 0] }, 1, 0] } },
          low: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $gt: ['$stock', 0] },
                    { $lte: ['$stock', LOW_STOCK] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          out: { $sum: { $cond: [{ $eq: ['$stock', 0] }, 1, 0] } },
        },
      },
    ]),
    orderStats({ store: store._id, ...PLACED }),
  ]);

  res.json({
    ...orders,
    totalProducts: products?.total ?? 0,
    availableProducts: products?.available ?? 0,
    lowStockProducts: products?.low ?? 0,
    outOfStockProducts: products?.out ?? 0,
  });
});

export default router;
