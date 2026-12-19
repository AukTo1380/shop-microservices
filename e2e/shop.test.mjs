// Runs against the whole system: docker compose up -d --build --wait, then node --test e2e/*.test.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import test from 'node:test';

const URL = process.env.SHOP_URL ?? 'http://localhost:8080';
const ADMIN = process.env.ADMIN_TOKEN;
if (!ADMIN) throw new Error('Set ADMIN_TOKEN');

async function call(method, path, body, headers = {}) {
  const res = await fetch(URL + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* the gateway answers in HTML */ }
  return { status: res.status, body: json };
}
const order = (items, key = randomUUID(), customer = 'Ahmad') => call('POST', '/api/orders', { customer, items }, { 'Idempotency-Key': key });
const stock = async (sku) => (await call('GET', `/api/products/${sku}`)).body.stock;
async function product(price, amount) {
  const sku = `T-${randomUUID().slice(0, 8)}`;
  const res = await call('POST', '/api/products', { sku, name: 'Test', price, stock: amount }, { 'X-Admin-Token': ADMIN });
  assert.equal(res.status, 201);
  return sku;
}

test('order is confirmed with an exact total', async () => {
  const sku = await product('0.10', 10);
  const res = await order([{ sku, quantity: 3 }]);
  assert.equal(res.status, 201);
  assert.equal(res.body.status, 'confirmed');
  assert.equal(res.body.total, '0.30');
  assert.equal(await stock(sku), 7);
  assert.deepEqual((await call('GET', `/api/orders/${res.body.id}`)).body, res.body);
});

test('internal routes and product writes are closed', async () => {
  assert.equal((await call('POST', '/internal/reservations', {})).status, 404);
  assert.equal((await call('POST', '/api/products', { sku: 'X', name: 'X', price: '1' })).status, 403);
});

test('20 parallel orders for 5 items: exactly 5 succeed', async () => {
  const sku = await product('10.00', 5);
  const results = await Promise.all(Array.from({ length: 20 }, () => order([{ sku, quantity: 1 }])));
  assert.equal(results.filter((r) => r.status === 201).length, 5);
  assert.equal(results.filter((r) => r.status === 409 && r.body.reason.code === 'out_of_stock').length, 15);
  assert.equal(await stock(sku), 0);
});

test('10 parallel clicks with one key make one order', async () => {
  const sku = await product('10.00', 50);
  const key = randomUUID();
  const results = await Promise.all(Array.from({ length: 10 }, () => order([{ sku, quantity: 2 }], key)));
  assert.ok(results.every((r) => r.status === 200 || r.status === 201), JSON.stringify(results.map((r) => r.status)));
  assert.equal(new Set(results.map((r) => r.body.id)).size, 1);
  assert.equal(await stock(sku), 48);
  assert.equal((await order([{ sku, quantity: 3 }], key)).status, 422);
});

test('an order survives a catalog outage', { skip: process.env.OUTAGE_TEST !== '1' }, async () => {
  const sku = await product('10.00', 5);
  const key = randomUUID();
  execFileSync('docker', ['compose', 'stop', 'catalog'], { stdio: 'ignore' });
  try {
    assert.equal((await order([{ sku, quantity: 1 }], key)).status, 503);
  } finally {
    execFileSync('docker', ['compose', 'up', '-d', '--wait', 'catalog'], { stdio: 'ignore' });
  }
  const retry = await order([{ sku, quantity: 1 }], key);
  assert.equal(retry.status, 200);
  assert.equal(retry.body.status, 'confirmed');
  assert.equal(await stock(sku), 4);
});
