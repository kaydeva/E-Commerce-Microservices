import type { Pool, PoolClient } from 'pg';

type Queryable = Pool | PoolClient;

export type DqlStatus = 'pending' | 'scheduled' | 'replaying' | 'resolved' | 'discarded';

export interface DeadLetterRow {
  id: string;
  event_id: string;
  event_type: string;
  exchange: string;
  routing_key: string;
  queue: string;
  payload: unknown;
  headers: unknown;
  first_reason: string;
  last_reason: string;
  attempts: number;
  status: DqlStatus;
  next_run_at: string | null;
  created_at: string;
  updated_at: string;
}

export const deadLetterRepository = {
  /**
   * Record a dead-lettered event. If the same (eventId, queue) is captured
   * again after a replay, bump the attempt counter. Once the counter exceeds
   * the configured maximum, auto-retry stops (a human can still replay).
   */
  async upsert(q: Queryable, row: {
    id: string;
    eventId: string;
    eventType: string;
    exchange: string;
    routingKey: string;
    queue: string;
    payload: unknown;
    headers: unknown;
    reason: string;
    maxRetries: number;
  }): Promise<DeadLetterRow> {
    const { rows } = await q.query(
      `INSERT INTO dead_letters
         (id, event_id, event_type, exchange, routing_key, queue, payload, headers, first_reason, last_reason, attempts, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $9, 1,
               CASE WHEN 1 > $10 THEN 'discarded' ELSE 'pending' END)
       ON CONFLICT (event_id, queue) DO UPDATE SET
         last_reason = EXCLUDED.last_reason,
         attempts = dead_letters.attempts + 1,
         status = CASE
           WHEN dead_letters.attempts + 1 > $10 THEN 'discarded'
           WHEN dead_letters.status = 'resolved' THEN 'pending'
           ELSE dead_letters.status
         END,
         next_run_at = NULL,
         updated_at = now()
       RETURNING *`,
      [
        row.id,
        row.eventId,
        row.eventType,
        row.exchange,
        row.routingKey,
        row.queue,
        JSON.stringify(row.payload),
        JSON.stringify(row.headers),
        row.reason,
        row.maxRetries
      ]
    );
    return rows[0];
  },

  async markReplaying(q: Queryable, id: string): Promise<void> {
    await q.query(`UPDATE dead_letters SET status = 'replaying', updated_at = now() WHERE id = $1`, [id]);
  },

  async markResolved(q: Queryable, id: string): Promise<void> {
    await q.query(`UPDATE dead_letters SET status = 'resolved', next_run_at = now(), updated_at = now() WHERE id = $1`, [id]);
  },

  async markDiscarded(q: Queryable, id: string): Promise<void> {
    await q.query(`UPDATE dead_letters SET status = 'discarded', updated_at = now() WHERE id = $1`, [id]);
  },

  async schedule(q: Queryable, id: string, nextRunAt: string): Promise<void> {
    await q.query(`UPDATE dead_letters SET status = 'scheduled', next_run_at = $2, updated_at = now() WHERE id = $1`, [id, nextRunAt]);
  },

  async findDue(q: Queryable, limit: number): Promise<DeadLetterRow[]> {
    const { rows } = await q.query(
      `SELECT * FROM dead_letters
        WHERE status IN ('pending', 'scheduled', 'replaying')
          AND (next_run_at IS NULL OR next_run_at <= now())
        ORDER BY created_at
        LIMIT $1
        FOR UPDATE SKIP LOCKED`,
      [limit]
    );
    return rows;
  },

  async findById(q: Queryable, id: string): Promise<DeadLetterRow | null> {
    const { rows } = await q.query('SELECT * FROM dead_letters WHERE id = $1', [id]);
    return rows[0] ?? null;
  },

  async list(
    q: Queryable,
    page: number,
    pageSize: number,
    status?: string,
    eventType?: string
  ): Promise<{ rows: DeadLetterRow[]; total: number }> {
    const where: string[] = ['1 = 1'];
    const params: unknown[] = [];
    if (status) {
      params.push(status);
      where.push(`status = $${params.length}`);
    }
    if (eventType) {
      params.push(eventType);
      where.push(`event_type = $${params.length}`);
    }
    const whereSql = where.join(' AND ');
    const { rows: countRows } = await q.query(`SELECT count(*)::int AS total FROM dead_letters WHERE ${whereSql}`, params);
    const total = Number(countRows[0].total);
    const offset = (page - 1) * pageSize;
    const { rows } = await q.query(
      `SELECT * FROM dead_letters WHERE ${whereSql} ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, pageSize, offset]
    );
    return { rows, total };
  },

  async stats(q: Queryable): Promise<Array<{ event_type: string; status: string; count: string }>> {
    const { rows } = await q.query(
      `SELECT event_type, status, count(*)::text AS count FROM dead_letters GROUP BY event_type, status ORDER BY event_type`
    );
    return rows;
  }
};
