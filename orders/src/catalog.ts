import { HttpError, type Item } from './validate.js';

export interface Line extends Item { name: string; price: string; total: string }
export type Reservation =
  | { ok: true; lines: Line[]; total: string }
  | { ok: false; code: string; detail: string };
export type Reserve = (key: string, items: Item[]) => Promise<Reservation>;

/** Ask the catalog service to take stock. Safe to repeat with the same key. */
export function createReserve(baseUrl: string, token: string, timeoutMs = 3000): Reserve {
  return async (key, items) => {
    let res: Response;
    let body: Record<string, unknown>;
    try {
      res = await fetch(`${baseUrl}/internal/reservations`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-internal-token': token },
        body: JSON.stringify({ key, items }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      body = (await res.json()) as Record<string, unknown>;
    } catch {
      throw new HttpError(503, 'catalog_unavailable', 'The catalog is not available. Retry with the same Idempotency-Key.');
    }
    if (res.ok) return { ok: true, lines: body.lines as Line[], total: String(body.total) };
    if ((res.status === 404 || res.status === 409) && typeof body.code === 'string') return { ok: false, code: body.code, detail: String(body.detail) };
    throw new HttpError(502, 'catalog_error', 'The catalog returned an unexpected answer.');
  };
}
