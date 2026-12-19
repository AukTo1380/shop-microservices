import assert from 'node:assert/strict';
import test from 'node:test';
import { HttpError, parseKey, parseOrder } from '../src/validate.js';

const ok = { customer: ' Ahmad ', items: [{ sku: 'B', quantity: 1 }, { sku: 'A', quantity: 2 }] };

test('cleans and sorts a valid order', () => {
  assert.deepEqual(parseOrder(ok), { customer: 'Ahmad', items: [{ sku: 'A', quantity: 2 }, { sku: 'B', quantity: 1 }] });
});

test('drops fields it does not know', () => {
  const parsed = parseOrder({ ...ok, status: 'confirmed', total: '0' });
  assert.deepEqual(Object.keys(parsed), ['customer', 'items']);
});

test('rejects bad orders', () => {
  const items = (item: unknown) => ({ customer: 'A', items: [item] });
  const cases: unknown[] = [
    null, [], 'x', {}, { customer: '', items: ok.items }, { customer: 'A', items: [] }, { customer: { $ne: '' }, items: ok.items },
    items({ sku: 'A', quantity: 0 }), items({ sku: 'A', quantity: -1 }), items({ sku: 'A', quantity: 1.5 }), items({ sku: 'A', quantity: '1' }),
    items({ sku: 'A', quantity: 1001 }), items({ sku: { $gt: '' }, quantity: 1 }), items({ sku: '../x', quantity: 1 }),
    { customer: 'A', items: [{ sku: 'A', quantity: 1 }, { sku: 'A', quantity: 1 }] },
  ];
  for (const body of cases) assert.throws(() => parseOrder(body), HttpError, JSON.stringify(body));
});

test('checks the idempotency key', () => {
  assert.equal(parseKey('order-0001'), 'order-0001');
  for (const key of [undefined, '', 'short', 'has space 1', 'x'.repeat(65)]) assert.throws(() => parseKey(key), HttpError);
});
