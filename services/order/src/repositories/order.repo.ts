import type { Pool, PoolClient } from 'pg';

type Queryable = Pool | PoolClient;

export interface OrderRow {
  id: string;
  checkout_id: string;
  user_id: string;
  status: string;
  total_amount_cents: number | null;
  currency: string | null;
  items: unknown;
  payment_id: string | null;
  paid_at: string | null;
  failure_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface InsertOrder {
  id: string;
  checkoutId: string;
  userId: string;
  status: string;
  totalAmountCents: number | null;
  currency: string | null;
  items: unknown;
  paymentId: string | null;
  paidAt: string | null;
  failureReason: string | null;
}

export const orderRepository = {
  async findByCheckout(q: Queryable, checkoutId: string): Promise<OrderRow | null> {
    const { rows } = await q.query('SELECT * FROM orders WHERE checkout_id = $1', [checkoutId]);
    return rows[0] ?? null;
  },

  async insert(q: Queryable, order: InsertOrder): Promise<void> {
    await q.query(
      `INSERT INTO orders
         (id, checkout_id, user_id, status, total_amount_cents, currency, items, payment_id, paid_at, failure_reason)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        order.id,
        order.checkoutId,
        order.userId,
        order.status,
        order.totalAmountCents,
        order.currency,
        order.items !== null ? JSON.stringify(order.items) : null,
        order.paymentId,
        order.paidAt,
        order.failureReason
      ]
    );
  },

  async update(q: Queryable, id: string, fields: Record<string, unknown>): Promise<void> {
    const entries = Object.entries(fields).filter(([, v]) => v !== undefined);
    if (entries.length === 0) return;

    const sets = entries.map(([col], i) => `${this.colToDb(col)} = $${i + 1}`).join(', ');
    const values = entries.map(([, v]) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : v));
    await q.query(`UPDATE orders SET ${sets}, updated_at = now() WHERE id = $${entries.length + 1}`, [...values, id]);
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

  async findById(q: Queryable, id: string): Promise<OrderRow | null> {
    const { rows } = await q.query('SELECT * FROM orders WHERE id = $1', [id]);
    return rows[0] ?? null;
  },

  async findByUser(
    q: Queryable,
    userId: string,
    page: number,
    pageSize: number,
    status?: string
  ): Promise<{ rows: OrderRow[]; total: number }> {
    const where: string[] = ['user_id = $1'];
    const params: unknown[] = [userId];
    if (status) {
      where.push(`status = $${params.length + 1}`);
      params.push(status);
    }
    const whereSql = where.join(' AND ');

    const { rows: countRows } = await q.query(`SELECT count(*)::int AS total FROM orders WHERE ${whereSql}`, params);
    const total = Number(countRows[0].total);

    const offset = (page - 1) * pageSize;
    const { rows } = await q.query(
      `SELECT * FROM orders WHERE ${whereSql} ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, pageSize, offset]
    );
    return { rows, total };
  },

  colToDb(col: string): string {
    const map: Record<string, string> = {
      status: 'status',
      totalAmountCents: 'total_amount_cents',
      currency: 'currency',
      items: 'items',
      paymentId: 'payment_id',
      paidAt: 'paid_at',
      failureReason: 'failure_reason'
    };
    const db = map[col];
    if (!db) throw new Error(`Unknown order column: ${col}`);
    return db;
  }
};
