import type { Pool, PoolClient } from 'pg';

type Queryable = Pool | PoolClient;

export type NotificationChannel = 'email' | 'sms';

export interface NotificationRow {
  id: string;
  user_id: string;
  channel: NotificationChannel;
  template: string;
  subject: string | null;
  body: string | null;
  status: 'pending' | 'sent' | 'failed';
  payload: unknown;
  error: string | null;
  sent_at: string | null;
  created_at: string;
}

export const notificationRepository = {
  async insert(
    q: Queryable,
    row: {
      id: string;
      userId: string;
      channel: NotificationChannel;
      template: string;
      subject: string | null;
      body: string | null;
      payload: unknown;
      sourceEventId: string;
    }
  ): Promise<void> {
    await q.query(
      `INSERT INTO notifications (id, user_id, channel, template, subject, body, payload, source_event_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)`,
      [row.id, row.userId, row.channel, row.template, row.subject, row.body, JSON.stringify(row.payload), row.sourceEventId]
    );
  },

  async findBySourceEventId(q: Queryable, sourceEventId: string): Promise<NotificationRow | null> {
    const { rows } = await q.query('SELECT * FROM notifications WHERE source_event_id = $1', [sourceEventId]);
    return rows[0] ?? null;
  },

  async markSent(q: Queryable, sourceEventId: string): Promise<void> {
    await q.query(
      `UPDATE notifications SET status = 'sent', error = NULL, sent_at = now() WHERE source_event_id = $1`,
      [sourceEventId]
    );
  },

  async markFailed(q: Queryable, sourceEventId: string, error: string): Promise<void> {
    await q.query(
      `UPDATE notifications SET status = 'failed', error = $2 WHERE source_event_id = $1`,
      [sourceEventId, error.slice(0, 2000)]
    );
  }
};
