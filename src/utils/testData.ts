export const SKUS = {
  laptop: 'SKU-LAPTOP',
  mouse: 'SKU-MOUSE',
  tracked: 'SKU-TRACKED', // low stock, used only by stock-tracking tests
  outOfStock: 'SKU-OOS',
} as const;

/** Test cards understood by payment-service (decided by the last 4 digits). */
export const CARDS = {
  ok: '4242424242424242',
  declined: '4000000000000002',
  insufficientFunds: '4000000000009995',
} as const;

export const orderPayload = (o: { sku?: string; quantity?: number; cardNumber?: string } = {}) => ({
  sku: o.sku ?? SKUS.mouse,
  quantity: o.quantity ?? 1,
  cardNumber: o.cardNumber ?? CARDS.ok,
});
