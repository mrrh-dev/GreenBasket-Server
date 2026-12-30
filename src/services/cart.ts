import type { ClientSession } from 'mongoose';
import { Cart } from '../models/Cart.js';
import { Product } from '../models/Product.js';
import { priceOrder } from '../utils/pricing.js';
import { visibleStoreIds } from './catalog.js';

const deliveryRule = {
  charge: Number(process.env.DELIVERY_CHARGE ?? 60),
  freeFrom: Number(process.env.FREE_DELIVERY_MIN ?? 1000),
};

/** The user's cart with current prices, grouped into one future order per store. */
export async function loadCart(
  userId: string,
  session: ClientSession | null = null,
) {
  const cart = await Cart.findOne({ user: userId }).session(session);
  const entries = cart?.items ?? [];

  const storeIds = await visibleStoreIds(session);
  const products = await Product.find({
    _id: { $in: entries.map((e) => e.product) },
    store: { $in: storeIds },
  })
    .populate<{ store: { _id: unknown; name: string } }>('store', 'name')
    .session(session);
  const byId = new Map(products.map((p) => [p.id as string, p]));

  const items = entries.flatMap((entry) => {
    const product = byId.get(String(entry.product));
    if (!product) return [];
    return [
      {
        productId: product.id as string,
        name: product.name,
        image: product.image,
        unit: product.unit,
        storeId: String(product.store._id),
        storeName: product.store.name,
        price: product.price,
        finalPrice: product.finalPrice,
        stock: product.stock,
        quantity: entry.quantity,
      },
    ];
  });

  const groups = [...new Set(items.map((i) => i.storeId))].map((storeId) => {
    const lines = items.filter((i) => i.storeId === storeId);
    return { storeId, lines, totals: priceOrder(lines, deliveryRule) };
  });

  const sum = (key: 'subtotal' | 'discount' | 'deliveryCharge' | 'total') =>
    Math.round(groups.reduce((total, g) => total + g.totals[key], 0) * 100) /
    100;

  return {
    items,
    groups,
    summary: {
      quantity: items.reduce((total, i) => total + i.quantity, 0),
      subtotal: sum('subtotal'),
      discount: sum('discount'),
      deliveryCharge: sum('deliveryCharge'),
      total: sum('total'),
    },
  };
}
