import type { Pool, PoolClient } from 'pg';

type Queryable = Pool | PoolClient;

export interface CatalogItemRow {
  sku: string;
  name: string;
  unit_price_cents: number;
  currency: string;
}

export interface CheckoutRow {
  id: string;
  user_id: string;
  currency: string;
  total_amount_cents: number;
  status: string;
  items: unknown;
  shipping_address: unknown;
  idempotency_key: string | null;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface IdempotencyRow {
  key: string;
  user_id: string;
  method: string;
  path: string;
  request_hash: string;
  response_status: number;
  response_body: unknown;
  created_at: string;
  expires_at: string;
}

export const checkoutRepository = {
  async findCatalogItem(q: Queryable, sku: string, currency: string): Promise<CatalogItemRow | null> {
    const { rows } = await q.query(
      'SELECT sku, name, unit_price_cents, currency FROM catalog_items WHERE sku = $1 AND currency = $2 AND active = true',
      [sku, currency]
    );
    return rows[0] ?? null;
  },

  async insertCheckout(
    q: Queryable,
    row: {
      id: string;
      userId: string;
      currency: string;
      totalAmountCents: number;
      status: string;
      items: unknown;
      shippingAddress: unknown;
      idempotencyKey: string | null;
      expiresAt: string | null;
    }
  ): Promise<void> {
    await q.query(
      `INSERT INTO checkouts
         (id, user_id, currency, total_amount_cents, status, items, shipping_address, idempotency_key, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        row.id,
        row.userId,
        row.currency,
        row.totalAmountCents,
        row.status,
        JSON.stringify(row.items),
        JSON.stringify(row.shippingAddress),
        row.idempotencyKey,
        row.expiresAt
      ]
    );
  },

  async insertOutboxEvent(
    q: Queryable,
    row: { eventId: string; eventType: string; payload: string }
  ): Promise<void> {
    await q.query(
      'INSERT INTO outbox_events (event_id, event_type, payload) VALUES ($1, $2, $3::jsonb)',
      [row.eventId, row.eventType, row.payload]
    );
  },

  async findById(q: Queryable, id: string): Promise<CheckoutRow | null> {
    const { rows } = await q.query('SELECT * FROM checkouts WHERE id = $1', [id]);
    return rows[0] ?? null;
  },

  async findByUser(q: Queryable, userId: string, page: number, pageSize: number, status?: string): Promise<{ rows: CheckoutRow[]; total: number }> {
    const where: string[] = ['user_id = $1'];
    const params: unknown[] = [userId];
    if (status) {
      where.push(`status = $${params.length + 1}`);
      params.push(status);
    }
    const whereSql = where.join(' AND ');

    const countParams = [...params];
    const { rows: countRows } = await q.query(`SELECT count(*)::int AS total FROM checkouts WHERE ${whereSql}`, countParams);
    const total = Number(countRows[0].total);

    const offset = (page - 1) * pageSize;
    const { rows } = await q.query(
      `SELECT * FROM checkouts WHERE ${whereSql} ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, pageSize, offset]
    );
    return { rows, total };
  },

  async updateStatus(q: Queryable, id: string, status: string): Promise<void> {
    await q.query(
      'UPDATE checkouts SET status = $2, updated_at = now() WHERE id = $1',
      [id, status]
    );
  },

  async findIdempotencyKey(q: Queryable, key: string, userId: string): Promise<IdempotencyRow | null> {
    const { rows } = await q.query(
      'SELECT * FROM idempotency_keys WHERE key = $1 AND user_id = $2',
      [key, userId]
    );
    return rows[0] ?? null;
  },

  async insertIdempotencyKey(
    q: Queryable,
    row: {
      key: string;
      userId: string;
      method: string;
      path: string;
      requestHash: string;
      responseStatus: number;
      responseBody: unknown;
      expiresAt: string;
    }
  ): Promise<void> {
    await q.query(
      `INSERT INTO idempotency_keys (key, user_id, method, path, request_hash, response_status, response_body, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)`,
      [
        row.key,
        row.userId,
        row.method,
        row.path,
        row.requestHash,
        row.responseStatus,
        JSON.stringify(row.responseBody),
        row.expiresAt
      ]
    );
  }
};
