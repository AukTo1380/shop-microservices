# shop-microservices

[![CI](https://github.com/AukTo1380/shop-microservices/actions/workflows/ci.yml/badge.svg)](https://github.com/AukTo1380/shop-microservices/actions/workflows/ci.yml)

A small shop backend built from two independent services. It focuses on two things that go wrong in real shops: **selling stock that is not there**, and **creating an order twice** when a customer double-clicks or the connection drops.

```mermaid
flowchart LR
  client([Client]) --> gateway[Gateway<br/>Nginx]
  gateway -->|/api/products| catalog[Catalog<br/>Django REST]
  gateway -->|/api/orders| orders[Orders<br/>Node.js, TypeScript]
  orders -->|reserve stock| catalog
  catalog --> pg[(PostgreSQL)]
  orders --> mongo[(MongoDB)]
```

## What it guarantees

| Problem | How it is handled | Test |
|---|---|---|
| Many people buy the last item | Product rows are locked while stock is taken | 20 parallel orders for 5 items: exactly 5 succeed |
| Double click or retry | Every order needs an `Idempotency-Key`; stock is taken once per order | 10 parallel requests with one key make one order |
| A service goes down | The order stays `pending`; a retry with the same key finishes it | The catalog is stopped during an order, then started again |
| Half an order | All items are reserved or none are | Unit test |
| Rounding errors | Money is decimal in the catalog and a string in JSON | 3 × 0.10 = `0.30` |

All of these tests run on every pull request, against the real system in Docker.

## Run it

You need Docker.

```bash
cp .env.example .env      # then replace every value with a long random string
docker compose up -d --build --wait
```

Add a product, then order it:

```bash
source .env
curl -X POST localhost:8080/api/products \
  -H "X-Admin-Token: $ADMIN_TOKEN" -H "Content-Type: application/json" \
  -d '{"sku":"TEA-1","name":"Green tea","price":"120.50","stock":10}'

curl -X POST localhost:8080/api/orders \
  -H "Idempotency-Key: my-first-order" -H "Content-Type: application/json" \
  -d '{"customer":"Ahmad","items":[{"sku":"TEA-1","quantity":2}]}'
```

## API

| Request | Purpose |
|---|---|
| `GET /api/products`, `GET /api/products/{sku}` | Read products |
| `POST /api/products` | Add a product (needs `X-Admin-Token`) |
| `POST /api/orders` | Place an order (needs `Idempotency-Key`) |
| `GET /api/orders/{id}` | Read one order |

`POST /api/orders` answers `201` for a new order, `200` for a repeated one, `409` when stock is missing, `422` when the key was used for a different order, and `503` when it is safe to retry.

## Limits

This is a demonstration, not a finished shop. It has no customer accounts, payments, rate limiting or HTTPS, and a reservation is never released because orders cannot be cancelled yet.

## Tests

```bash
cd orders && npm ci && npm test
node --env-file=.env --test e2e/*.test.mjs                  # system must be running
OUTAGE_TEST=1 node --env-file=.env --test e2e/*.test.mjs    # also stops and restarts the catalog
```

The catalog tests need PostgreSQL and run in [CI](.github/workflows/ci.yml).

## License

MIT
