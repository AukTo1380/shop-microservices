import { MongoClient } from 'mongodb';
import { createApp } from './app.js';
import { createReserve } from './catalog.js';
import type { Order } from './orders.js';

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable: ${name}`);
  return value;
}

const client = new MongoClient(env('MONGO_URL'));
await client.connect();
const orders = client.db().collection<Order>('orders');
await orders.createIndex({ key: 1 }, { unique: true });

const app = createApp(orders, createReserve(env('CATALOG_URL'), env('INTERNAL_TOKEN')), () => client.db().command({ ping: 1 }));
const server = app.listen(3000, () => console.log('orders listening on 3000'));

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => server.close(() => void client.close().then(() => process.exit(0))));
}
