interface Line {
  price: number;
  finalPrice: number;
  quantity: number;
}

interface DeliveryRule {
  charge: number;
  freeFrom: number;
}

const round = (value: number) => Math.round(value * 100) / 100;

/** Totals for the items of one store. Delivery is charged once per store. */
export function priceOrder(lines: Line[], rule: DeliveryRule) {
  const subtotal = round(lines.reduce((sum, l) => sum + l.price * l.quantity, 0));
  const discounted = round(lines.reduce((sum, l) => sum + l.finalPrice * l.quantity, 0));
  const deliveryCharge = discounted >= rule.freeFrom ? 0 : rule.charge;

  return {
    subtotal,
    discount: round(subtotal - discounted),
    deliveryCharge,
    total: round(discounted + deliveryCharge),
  };
}
