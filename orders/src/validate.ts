export interface Item { sku: string; quantity: number }
export interface OrderInput { customer: string; items: Item[] }

export class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

const bad = (message: string) => new HttpError(400, 'invalid_order', message);
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Check the request body and return a clean copy, with items sorted so equal orders compare equal. */
export function parseOrder(body: unknown): OrderInput {
  if (!isObject(body)) throw bad('Send a JSON object.');
  const customer = typeof body.customer === 'string' ? body.customer.trim() : '';
  if (!customer || customer.length > 200) throw bad('customer must be 1 to 200 characters.');
  if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 50) throw bad('items must hold 1 to 50 products.');
  const items = body.items.map((raw: unknown): Item => {
    if (!isObject(raw) || typeof raw.sku !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(raw.sku)) throw bad('Every item needs a valid sku.');
    const quantity = raw.quantity;
    if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity < 1 || quantity > 1000) throw bad('quantity must be a whole number from 1 to 1000.');
    return { sku: raw.sku, quantity };
  });
  if (new Set(items.map((i) => i.sku)).size !== items.length) throw bad('Each product may appear only once.');
  items.sort((a, b) => (a.sku < b.sku ? -1 : 1));
  return { customer, items };
}

export function parseKey(value: string | undefined): string {
  if (!value || !/^[A-Za-z0-9_-]{8,64}$/.test(value)) throw new HttpError(400, 'invalid_key', 'Idempotency-Key must be 8 to 64 letters, digits, - or _.');
  return value;
}
