import express, { type NextFunction, type Request, type Response } from 'express';
import type { Collection } from 'mongodb';
import type { Reserve } from './catalog.js';
import { placeOrder, type Order } from './orders.js';
import { HttpError, parseKey, parseOrder } from './validate.js';

const view = ({ _id, key: _key, ...rest }: Order) => ({ id: _id, ...rest });

export function createApp(orders: Collection<Order>, reserve: Reserve, ping: () => Promise<unknown>) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '32kb' }));

  app.get('/healthz', async (_req, res) => {
    await ping();
    res.json({ status: 'ok' });
  });

  app.post('/api/orders', async (req, res) => {
    const key = parseKey(req.get('Idempotency-Key'));
    const { order, created } = await placeOrder(orders, reserve, key, parseOrder(req.body));
    res.status(order.status === 'rejected' ? 409 : created ? 201 : 200).json(view(order));
  });

  app.get('/api/orders/:id', async (req, res) => {
    const order = await orders.findOne({ _id: req.params.id });
    if (!order) throw new HttpError(404, 'not_found', 'Order not found.');
    res.json(view(order));
  });

  app.use((_req, _res, next) => next(new HttpError(404, 'not_found', 'Not found.')));

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof HttpError) {
      res.status(error.status).json({ code: error.code, detail: error.message });
      return;
    }
    const status = (error as { status?: unknown }).status; // body parser errors
    if (typeof status === 'number' && status >= 400 && status < 500) {
      res.status(status).json({ code: 'invalid_request', detail: 'The request could not be read.' });
      return;
    }
    console.error(error); // details stay in the log, never in the answer
    res.status(500).json({ code: 'internal_error', detail: 'Something went wrong.' });
  });
  return app;
}
