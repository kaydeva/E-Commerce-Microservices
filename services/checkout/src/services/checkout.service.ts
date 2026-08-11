import type { Pool } from 'pg';
import {
  AppError,
  ValidationError,
  ConflictError,
  createEnvelope,
  fromCents,
  sha256,
  uuid,
  type PoolClient
} from '@commerce/shared';
import { checkoutRepository as repo, type CheckoutRow } from '../repositories/checkout.repo';
import type { CreateCheckoutBody } from '../schemas';

export interface CheckoutView {
  id: string;
  userId: string;
  currency: string;
  totalAmountCents: number;
  totalAmount: string;
  status: string;
  items: Array<{
    sku: string;
    name: string;
    quantity: number;
    unitPriceCents: number;
    lineTotalCents: number;
  }>;
  shippingAddress: unknown;
  idempotencyKey?: string;
  createdAt: string;
  updatedAt: string;
}

function toView(row: CheckoutRow): CheckoutView {
  return {
    id: row.id,
    userId: row.user_id,
    currency: row.currency,
    totalAmountCents: row.total_amount_cents,
    totalAmount: fromCents(row.total_amount_cents),
    status: row.status,
    items: row.items as CheckoutView['items'],
    shippingAddress: row.shipping_address,
    idempotencyKey: row.idempotency_key ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

const IDEMPOTENCY_KEY_TTL_MS = 24 * 60 * 60 * 1000; // 24h

export class CheckoutService {
  constructor(private readonly pool: Pool) {}

  /**
   * Create a checkout and enqueue `checkout.created` in the transactional
   * outbox. The whole operation (checkout row + outbox row + idempotency key)
   * commits atomically.
   *
   * Idempotency: a caller that repeats the exact same request under the same
   * `Idempotency-Key` receives the cached first response instead of creating a
   * duplicate checkout. Reusing a key with a different payload is a conflict.
   */
  async create(
    userId: string,
    body: CreateCheckoutBody,
    options: { idempotencyKey?: string; method: string; path: string; rawBody: string }
  ): Promise<{ statusCode: number; body: CheckoutView }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      if (options.idempotencyKey) {
        const existing = await repo.findIdempotencyKey(client, options.idempotencyKey, userId);
        if (existing) {
          if (existing.request_hash !== sha256(options.rawBody)) {
            throw new ConflictError(
              `Idempotency key "${options.idempotencyKey}" was already used with a different request payload`
            );
          }
          const cached = existing.response_body as unknown as CheckoutView;
          return { statusCode: existing.response_status, body: cached };
        }
      }

      const items = await this.buildItems(client, body);
      const totalAmountCents = items.reduce((sum, i) => sum + i.lineTotalCents, 0);

      const checkoutId = uuid();
      const status = 'created';
      const now = new Date().toISOString();
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

      await repo.insertCheckout(client, {
        id: checkoutId,
        userId,
        currency: body.currency,
        totalAmountCents,
        status,
        items,
        shippingAddress: body.shippingAddress,
        idempotencyKey: options.idempotencyKey ?? null,
        expiresAt
      });

      const envelope = createEnvelope({
        eventType: 'checkout.created',
        partitionKey: checkoutId,
        source: 'checkout-service',
        data: {
          checkoutId,
          userId,
          currency: body.currency,
          totalAmountCents,
          items: items.map(({ sku, quantity, unitPriceCents, name }) => ({ sku, quantity, unitPriceCents, name })),
          shippingAddress: body.shippingAddress,
          expiresAt
        }
      });
      await repo.insertOutboxEvent(client, {
        eventId: envelope.eventId,
        eventType: envelope.eventType,
        payload: JSON.stringify(envelope)
      });

      const view = toView({
        id: checkoutId,
        user_id: userId,
        currency: body.currency,
        total_amount_cents: totalAmountCents,
        status,
        items,
        shipping_address: body.shippingAddress,
        idempotency_key: options.idempotencyKey ?? null,
        expires_at: expiresAt,
        created_at: now,
        updated_at: now
      });

      if (options.idempotencyKey) {
        await repo.insertIdempotencyKey(client, {
          key: options.idempotencyKey,
          userId,
          method: options.method,
          path: options.path,
          requestHash: sha256(options.rawBody),
          responseStatus: 201,
          responseBody: view,
          expiresAt: new Date(Date.now() + IDEMPOTENCY_KEY_TTL_MS).toISOString()
        });
      }

      await client.query('COMMIT');
      return { statusCode: 201, body: view };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async get(userId: string, checkoutId: string): Promise<CheckoutView> {
    const row = await repo.findById(this.pool, checkoutId);
    if (!row) throw new AppError(404, 'Checkout not found', 'CHECKOUT_NOT_FOUND');
    if (row.user_id !== userId) throw new AppError(403, 'Access denied', 'FORBIDDEN');
    return toView(row);
  }

  async list(
    userId: string,
    page: number,
    pageSize: number,
    status?: string
  ): Promise<{ data: CheckoutView[]; meta: { page: number; pageSize: number; total: number } }> {
    const { rows, total } = await repo.findByUser(this.pool, userId, page, pageSize, status);
    return { data: rows.map(toView), meta: { page, pageSize, total } };
  }

  /** Called by the payment-events consumer. Caller owns the transaction. */
  async applyPaymentOutcome(
    client: PoolClient,
    checkoutId: string,
    status: 'paid' | 'failed'
  ): Promise<CheckoutRow | null> {
    const row = await repo.findById(client, checkoutId);
    if (!row) return null;
    const target =
      status === 'paid'
        ? 'paid'
        : row.status === 'paid'
          ? 'paid' // a payment already succeeded; never regress to failed
          : 'failed';
    await repo.updateStatus(client, checkoutId, target);
    return { ...row, status: target };
  }

  private async buildItems(
    client: PoolClient,
    body: CreateCheckoutBody
  ): Promise<CheckoutView['items']> {
    const problems: string[] = [];
    const items: CheckoutView['items'] = [];

    for (const item of body.items) {
      const catalog = await repo.findCatalogItem(client, item.sku, body.currency);
      if (!catalog) {
        problems.push(`SKU "${item.sku}" is not available in ${body.currency}`);
        continue;
      }
      items.push({
        sku: catalog.sku,
        name: catalog.name,
        quantity: item.quantity,
        unitPriceCents: catalog.unit_price_cents,
        lineTotalCents: catalog.unit_price_cents * item.quantity
      });
    }

    if (problems.length > 0) {
      throw new ValidationError('Cart contains invalid items', { invalidItems: problems });
    }
    return items;
  }
}
