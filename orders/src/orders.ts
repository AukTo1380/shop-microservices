import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { MongoServerError, type Collection } from 'mongodb';
import type { Line, Reserve } from './catalog.js';
import { HttpError, type Item, type OrderInput } from './validate.js';

export interface Order {
  _id: string;
  key: string;
  customer: string;
  items: Item[];
  status: 'pending' | 'confirmed' | 'rejected';
  lines?: Line[];
  total?: string;
  reason?: { code: string; detail: string };
  createdAt: Date;
}

/**
 * Save the order as pending, then take stock, then confirm or reject it.
 * If the process stops in between, a retry with the same key continues from where it was.
 */
export async function placeOrder(orders: Collection<Order>, reserve: Reserve, key: string, input: OrderInput): Promise<{ order: Order; created: boolean }> {
  let order: Order = { _id: randomUUID(), key, ...input, status: 'pending', createdAt: new Date() };
  let created = true;
  try {
    await orders.insertOne(order);
  } catch (error) {
    if (!(error instanceof MongoServerError) || error.code !== 11000) throw error;
    const existing = await orders.findOne({ key });
    if (!existing) throw error;
    if (existing.customer !== input.customer || !isDeepStrictEqual(existing.items, input.items)) {
      throw new HttpError(422, 'key_reused', 'This Idempotency-Key was used for a different order.');
    }
    order = existing;
    created = false;
  }
  if (order.status !== 'pending') return { order, created };

  const result = await reserve(order._id, order.items);
  const change = result.ok
    ? { status: 'confirmed' as const, lines: result.lines, total: result.total }
    : { status: 'rejected' as const, reason: { code: result.code, detail: result.detail } };
  // Only a pending order may change, so parallel retries cannot overwrite a final state.
  const updated = await orders.findOneAndUpdate({ _id: order._id, status: 'pending' }, { $set: change }, { returnDocument: 'after' });
  const final = updated ?? (await orders.findOne({ _id: order._id }));
  if (!final) throw new Error('Order disappeared');
  return { order: final, created };
}
