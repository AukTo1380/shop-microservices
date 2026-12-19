import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createReserve } from '../src/catalog.js';

async function withCatalog(status: number, body: string, run: (url: string) => Promise<void>) {
  const server = createServer((_req, res) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(body); });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  try { await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`); } finally { server.close(); }
}
const items = [{ sku: 'A', quantity: 1 }];

test('returns the reservation', () => withCatalog(201, '{"lines":[],"total":"0.30"}', async (url) => {
  assert.deepEqual(await createReserve(url, 't')('k', items), { ok: true, lines: [], total: '0.30' });
}));
test('a refusal is a result, not a failure', () => withCatalog(409, '{"code":"out_of_stock","detail":"no"}', async (url) => {
  assert.deepEqual(await createReserve(url, 't')('k', items), { ok: false, code: 'out_of_stock', detail: 'no' });
}));
test('a wrong token does not reject the order', () => withCatalog(403, '{"detail":"no"}', async (url) => {
  await assert.rejects(createReserve(url, 't')('k', items), { status: 502 });
}));
test('an unreachable catalog can be retried', async () => {
  await assert.rejects(createReserve('http://127.0.0.1:9', 't', 500)('k', items), { status: 503 });
});
