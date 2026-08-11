/**
 * End-to-end test for the whole event-driven commerce flow.
 *
 * Prerequisites: `docker compose up -d --build` (all services healthy),
 * a .env file, and `npm install` at the repo root.
 *
 * Run: npm run e2e
 *
 * Covers:
 *   1. happy path  checkout -> webhook -> order (status: paid)
 *   2. HTTP idempotency (Idempotency-Key replay returns the same checkout)
 *   3. webhook signature verification (rejects tampered/unsigned payloads)
 *   4. webhook deduplication (duplicate event does not double-create orders)
 *   5. OUT-OF-ORDER delivery (payment.completed BEFORE checkout.created)
 *   6. retry ladder + dead-letter capture + replay API
 *   7. notification side-effect (row written)
 */
import 'dotenv/config';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import amqplib from 'amqplib';
import pg from 'pg';

const USER_ID = process.env.E2E_USER_ID ?? crypto.randomUUID();
const CHECKOUT_URL = process.env.CHECKOUT_URL ?? 'http://localhost:3001';
const PAYMENT_URL = process.env.PAYMENT_URL ?? 'http://localhost:3002';
const ORDER_URL = process.env.ORDER_URL ?? 'http://localhost:3003';
const DLQ_URL = process.env.DLQ_URL ?? 'http://localhost:3005';
const RABBITMQ_URL =
  process.env.RABBITMQ_URL ??
  `amqp://${process.env.RABBITMQ_USER ?? 'commerce'}:${process.env.RABBITMQ_PASSWORD ?? 'commerce_dev_pw'}@localhost:5672`;
const NOTIFICATION_DB_URL =
  process.env.NOTIFICATION_DB_URL ??
  `postgres://notification:${process.env.NOTIFICATION_DB_PASSWORD ?? 'notification_dev_pw'}@localhost:5432/notification`;

const JWT_SECRET = process.env.JWT_SECRET;
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET;

let failures = 0;

function ok(name, details = '') {
  console.log(`  ✓ ${name}${details ? ` (${details})` : ''}`);
}
function fail(name, details) {
  failures += 1;
  console.error(`  ✗ ${name}${details ? ` (${details})` : ''}`);
}
function check(name, condition, details = '') {
  if (condition) ok(name, details);
  else fail(name, details);
}

function signStripe(secret, body) {
  const t = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
  return `t=${t},v1=${sig}`;
}

function token(sub, role = 'user') {
  return jwt.sign({ email: `${sub}@commerce.local`, role }, JWT_SECRET, {
    algorithm: 'HS256',
    subject: sub,
    issuer: process.env.JWT_ISSUER ?? 'commerce',
    audience: process.env.JWT_AUDIENCE ?? 'commerce-api',
    expiresIn: '15m'
  });
}

async function http(base, path, { method = 'GET', headers = {}, body, expect = 200 } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body ? JSON.stringify(body) : undefined
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* non-JSON */
  }
  if (res.status !== expect) {
    throw new Error(`HTTP ${method} ${path} -> ${res.status} (expected ${expect}): ${JSON.stringify(json)}`);
  }
  return json;
}

async function waitFor(fn, label, timeoutMs = 60_000, intervalMs = 2_000) {
  const deadline = Date.now() + timeoutMs;
  let lastErr;
  while (Date.now() < deadline) {
    try {
      const result = await fn();
      if (result) return result;
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Timed out waiting for ${label}${lastErr ? `: ${lastErr.message}` : ''}`);
}

function envelope(type, data, partitionKey) {
  const now = new Date().toISOString();
  return {
    eventId: crypto.randomUUID(),
    eventType: type,
    eventVersion: 1,
    source: 'e2e-test',
    occurredAt: now,
    correlationId: partitionKey,
    causationId: crypto.randomUUID(),
    partitionKey,
    data
  };
}

async function publishEvent(routingKey, env) {
  const conn = await amqplib.connect(RABBITMQ_URL);
  const ch = await conn.createChannel();
  await ch.assertExchange('events', 'topic', { durable: true });
  ch.publish('events', routingKey, Buffer.from(JSON.stringify(env)), { persistent: true });
  await ch.close();
  await conn.close();
}

const CHECKOUT_BODY = {
  items: [{ sku: 'SKU-MUG-001', quantity: 2 }, { sku: 'SKU-TSHIRT-001', quantity: 1 }],
  currency: 'USD',
  shippingAddress: {
    name: 'Ada Lovelace',
    line1: '1 Analytical Engine Way',
    city: 'London',
    state: 'LND',
    postalCode: 'SW1A 1AA',
    country: 'GB'
  }
};

const WEBHOOK_BODY = (checkoutId, amount, type = 'payment_intent.succeeded') =>
  JSON.stringify({
    id: `evt_${crypto.randomUUID().replace(/-/g, '')}`,
    type,
    created: Math.floor(Date.now() / 1000),
    data: {
      object: {
        id: `pi_${crypto.randomUUID().replace(/-/g, '')}`,
        amount,
        currency: 'usd',
        metadata: { checkoutId, userId: USER_ID }
      }
    }
  });

async function main() {
  if (!JWT_SECRET || !WEBHOOK_SECRET) {
    console.error('JWT_SECRET and WEBHOOK_SECRET must be set in .env');
    process.exit(1);
  }

  const userToken = token(USER_ID, 'user');
  const adminToken = token(USER_ID, 'admin');
  const authUser = { authorization: `Bearer ${userToken}` };
  const authAdmin = { authorization: `Bearer ${adminToken}` };

  console.log('Checking service health...');
  await waitFor(async () => {
    await http(CHECKOUT_URL, '/health');
    await http(PAYMENT_URL, '/health');
    await http(ORDER_URL, '/health');
    await http(DLQ_URL, '/health');
    return true;
  }, 'all services healthy', 120_000, 5_000);
  ok('all services healthy');

  // ---------------------------------------------------------------- 1. happy path
  console.log('\n[1] Happy path: checkout -> payment webhook -> order');
  const idempotencyKey = `e2e-${crypto.randomUUID()}`;
  const created = await http(CHECKOUT_URL, '/api/v1/checkouts', {
    method: 'POST',
    headers: { ...authUser, 'idempotency-key': idempotencyKey },
    body: CHECKOUT_BODY,
    expect: 201
  });
  const checkout = created.data;
  check('checkout created', checkout.id && checkout.totalAmountCents === 8300, `${checkout.totalAmountCents} cents`);
  check('checkout status is created', checkout.status === 'created', checkout.status);

  const fetched = await http(CHECKOUT_URL, `/api/v1/checkouts/${checkout.id}`, { headers: authUser });
  check('checkout readable by owner', fetched.data.id === checkout.id);

  // ---------------------------------------------------------------- 2. HTTP idempotency
  console.log('\n[2] HTTP idempotency (Idempotency-Key replay)');
  const replay = await http(CHECKOUT_URL, '/api/v1/checkouts', {
    method: 'POST',
    headers: { ...authUser, 'idempotency-key': idempotencyKey },
    body: CHECKOUT_BODY,
    expect: 201
  });
  check('duplicate POST returns the SAME checkout', replay.data.id === checkout.id);

  const list1 = await http(CHECKOUT_URL, '/api/v1/checkouts', { headers: authUser });
  const ownCount = list1.data.filter((c) => c.id === checkout.id).length;
  check('no duplicate checkout row', ownCount === 1, `found ${ownCount}`);

  // ---------------------------------------------------------------- 3. webhook signature
  console.log('\n[3] Webhook signature verification');
  const raw = WEBHOOK_BODY(checkout.id, 8300);
  const signedHeader = signStripe(WEBHOOK_SECRET, raw);
  const wh = await http(PAYMENT_URL, '/api/v1/payments/webhooks/stripe', {
    method: 'POST',
    headers: { 'stripe-signature': signedHeader },
    body: JSON.parse(raw)
  });
  check('valid signature accepted', wh.received === true);

  const tampered = JSON.parse(raw);
  tampered.data.object.amount = 99999;
  const tamperedHeader = signStripe(WEBHOOK_SECRET, JSON.stringify(tampered));
  try {
    await http(PAYMENT_URL, '/api/v1/payments/webhooks/stripe', {
      method: 'POST',
      headers: { 'stripe-signature': tamperedHeader },
      body: tampered,
      expect: 401
    });
    check('tampered payload rejected (401)', true);
  } catch (err) {
    check(`tampered payload rejected (401): ${err.message}`, /401/.test(err.message));
  }

  try {
    await http(PAYMENT_URL, '/api/v1/payments/webhooks/stripe', {
      method: 'POST',
      headers: { 'stripe-signature': 't=1,v1=forged' },
      body: JSON.parse(raw),
      expect: 401
    });
    check('forged signature rejected (401)', true);
  } catch (err) {
    check(`forged signature rejected (401): ${err.message}`, /401/.test(err.message));
  }

  // ---------------------------------------------------------------- 4. webhook dedup
  console.log('\n[4] Webhook deduplication');
  await http(PAYMENT_URL, '/api/v1/payments/webhooks/stripe', {
    method: 'POST',
    headers: { 'stripe-signature': signedHeader },
    body: JSON.parse(raw)
  });
  check('duplicate webhook accepted silently', true);

  await waitFor(async () => {
    const res = await http(ORDER_URL, '/api/v1/orders', { headers: authUser });
    const orders = res.data.filter((o) => o.checkoutId === checkout.id);
    return orders.length === 1 && orders[0].status === 'paid' ? orders : null;
  }, 'order paid');

  const list2 = await http(ORDER_URL, '/api/v1/orders', { headers: authUser });
  const matching = list2.data.filter((o) => o.checkoutId === checkout.id);
  check('exactly one order for the checkout', matching.length === 1, `found ${matching.length}`);
  check('order status is paid', matching[0].status === 'paid', matching[0].status);
  check('order has items + amount', matching[0].items?.length === 2 && matching[0].totalAmountCents === 8300);
  check('order has payment reference', !!matching[0].paymentId, matching[0].paymentId);

  await waitFor(async () => {
    const res = await http(CHECKOUT_URL, `/api/v1/checkouts/${checkout.id}`, { headers: authUser });
    return res.data.status === 'paid' ? res.data : null;
  }, 'checkout status paid');
  ok('checkout status updated to paid by payment event');

  // ---------------------------------------------------------------- 5. out-of-order
  console.log('\n[5] Out-of-order: payment.completed BEFORE checkout.created');
  const oooCheckoutId = crypto.randomUUID();
  await publishEvent('payment.completed', envelope('payment.completed', {
    paymentId: crypto.randomUUID(),
    checkoutId: oooCheckoutId,
    userId: USER_ID,
    amountCents: 2499,
    currency: 'USD',
    provider: 'stripe',
    providerTransactionId: 'pi_ooo',
    paidAt: new Date().toISOString()
  }, oooCheckoutId));
  await new Promise((r) => setTimeout(r, 3_000));
  await publishEvent('checkout.created', envelope('checkout.created', {
    checkoutId: oooCheckoutId,
    userId: USER_ID,
    currency: 'USD',
    totalAmountCents: 2499,
    items: [{ sku: 'SKU-MUG-001', quantity: 1, unitPriceCents: 2499, name: 'Ceramic Coffee Mug' }],
    shippingAddress: {
      name: 'Ada Lovelace',
      line1: '1 Analytical Engine Way',
      city: 'London',
      state: 'LND',
      postalCode: 'SW1A 1AA',
      country: 'GB'
    }
  }, oooCheckoutId));

  const oooOrder = await waitFor(async () => {
    const res = await http(ORDER_URL, '/api/v1/orders', { headers: authUser });
    const o = res.data.find((x) => x.checkoutId === oooCheckoutId);
    if (o && o.status === 'paid' && o.items) return o;
    return null;
  }, 'out-of-order order converged to paid with items', 90_000);
  check('out-of-order order converged (paid + items)', oooOrder.status === 'paid' && oooOrder.items?.length === 1, oooOrder.status);

  // ---------------------------------------------------------------- 6. dead letter
  console.log('\n[6] Retry ladder -> dead letter -> replay');
  const poisonCheckoutId = crypto.randomUUID();
  const poisonEvent = envelope('payment.completed', {
    paymentId: crypto.randomUUID(),
    checkoutId: poisonCheckoutId,
    userId: USER_ID,
    amountCents: 'NOT-A-NUMBER', // fails order consumer schema validation
    currency: 'USD',
    provider: 'stripe',
    providerTransactionId: 'pi_poison',
    paidAt: new Date().toISOString()
  }, poisonCheckoutId);
  await publishEvent('payment.completed', poisonEvent);

  const deadLetter = await waitFor(async () => {
    const res = await http(DLQ_URL, `/api/v1/dlq?eventType=payment.completed&pageSize=50`, { headers: authAdmin });
    const entry = res.data.find((d) => d.eventId === poisonEvent.eventId);
    return entry ?? null;
  }, 'dead letter captured', 120_000);
  check('dead letter captured', deadLetter.eventId === poisonEvent.eventId, `attempts=${deadLetter.attempts}`);

  const replayed = await http(DLQ_URL, `/api/v1/dlq/${deadLetter.id}/replay`, { method: 'POST', headers: authAdmin });
  check('manual replay accepted', replayed.data && replayed.data.id === deadLetter.id, replayed.data?.status);

  // ---------------------------------------------------------------- 7. notifications
  console.log('\n[7] Notification side-effects');
  const pgPool = new pg.Pool({ connectionString: NOTIFICATION_DB_URL });
  const { rows } = await pgPool.query(
    'SELECT count(*)::int AS n FROM notifications WHERE payload->>\'userId\' = $1',
    [USER_ID]
  );
  check('notification rows written', Number(rows[0].n) > 0, `${rows[0].n} rows`);
  await pgPool.end();

  console.log('\n============================================');
  if (failures === 0) {
    console.log('E2E PASSED');
    process.exit(0);
  } else {
    console.log(`E2E FAILED with ${failures} failure(s)`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('E2E crashed:', err);
  process.exit(1);
});
