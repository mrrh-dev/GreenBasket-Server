import { Router } from 'express';
import type { FilterQuery, SortOrder } from 'mongoose';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { Category } from '../models/Category.js';
import { Product } from '../models/Product.js';
import { Store } from '../models/Store.js';
import { visibleStoreIds } from '../services/catalog.js';
import {
  HttpError,
  escapeRegex,
  idParam,
  objectId,
  pageQuery,
  paginated,
} from '../utils/http.js';

const router = Router();

const SORTS: Record<string, Record<string, SortOrder>> = {
  newest: { createdAt: -1, _id: 1 },
  priceAsc: { finalPrice: 1, _id: 1 },
  priceDesc: { finalPrice: -1, _id: 1 },
  name: { name: 1, _id: 1 },
};

const flag = z.enum(['true', 'false']).optional();
const amount = z
  .union([z.literal(''), z.coerce.number().nonnegative()])
  .optional();

const productQuery = pageQuery.extend({
  q: z.string().trim().max(80).optional(),
  category: objectId.optional(),
  store: objectId.optional(),
  minPrice: amount,
  maxPrice: amount,
  inStock: flag,
  onSale: flag,
  sort: z.enum(['newest', 'priceAsc', 'priceDesc', 'name']).default('newest'),
});

router.get('/products', async (req, res) => {
  const query = productQuery.parse(req.query);
  const stores = await visibleStoreIds();
  const filter: FilterQuery<unknown> = { store: { $in: stores } };

  if (query.store) {
    filter.store = { $in: stores.filter((id) => String(id) === query.store) };
  }
  if (query.category) filter.category = query.category;
  if (query.q) filter.name = { $regex: escapeRegex(query.q), $options: 'i' };
  if (query.inStock === 'true') filter.stock = { $gt: 0 };
  if (query.onSale === 'true') filter.discountPrice = { $ne: null };

  const min =
    typeof query.minPrice === 'number' ? { $gte: query.minPrice } : {};
  const max =
    typeof query.maxPrice === 'number' ? { $lte: query.maxPrice } : {};
  if (Object.keys({ ...min, ...max }).length)
    filter.finalPrice = { ...min, ...max };

  const [items, total] = await Promise.all([
    Product.find(filter)
      .sort(SORTS[query.sort])
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .populate('category', 'name')
      .populate('store', 'name'),
    Product.countDocuments(filter),
  ]);
  res.json(paginated(items, total, query.page, query.limit));
});

router.get('/products/:id', requireAuth(), async (req, res) => {
  const product = await Product.findOne({
    _id: idParam(req.params.id),
    store: { $in: await visibleStoreIds() },
  })
    .populate('category', 'name')
    .populate('store', 'name address phone');
  if (!product) throw new HttpError(404, 'This product is no longer available');
  res.json(product);
});

router.get('/categories', async (_req, res) => {
  res.json(await Category.find().sort({ name: 1 }));
});

router.get('/stores', async (_req, res) => {
  const ids = await visibleStoreIds();
  res.json(
    await Store.find({ _id: { $in: ids } }, '-manager').sort({ name: 1 }),
  );
});

export default router;
