# Security

## 1. Authentication & authorization

- **JWT (HS256)** signed with `JWT_SECRET` (≥ 32 chars, validated at boot).
  Tokens carry `sub` (user id), `email`, `role`; issuer, audience and expiry
  are enforced on every verification (`security/jwt.ts`).
- Middleware `authenticate()` rejects missing/malformed/expired tokens;
  `requireRole(...)` gates admin endpoints.
- **Ownership checks**: every resource read (`/checkouts/:id`, `/orders/:id`)
  verifies `row.user_id === req.user.sub`, so users cannot read each other's data.
- Upgrade path to RS256/EdDSA: swap the sign/verify implementation and the
  algorithm list; `JWT_SECRET` becomes a private key reference.

## 2. Webhook security

- HMAC-SHA256 over the **raw request body** (`captureRawBody` middleware),
  Stripe-style header `t=<ts>,v1=<hex>`.
- Verification in `utils/crypto.ts`:
  - constant-time compare (`crypto.timingSafeEqual`);
  - timestamp replay window (`WEBHOOK_TOLERANCE_SECONDS`, default 300s);
  - separate `WEBHOOK_SECRET` never shared with any other service.
- Invalid signatures return `401` and are never recorded as processed.

## 3. Input validation

- Every request body/query/param is validated by a **Zod** schema
  (`validateBody/validateQuery/validateParams`); violations return `422` with a
  structured error (no exception leaks).
- Body size limits: `express.json({ limit })` (16–64kb depending on service).
- The `Idempotency-Key` header is length-checked and stored server-side.

## 4. SQL injection

- All queries use parameterized statements via `pg` (`$1, $2, ...`). No user
  input is ever string-interpolated into SQL. Dynamic WHERE clauses are built
  from fixed fragments with parameter placeholders.
- Catalog lookups and status filters are enum/whitelist-constrained.

## 5. Rate limiting

- Fixed-window limiter backed by Redis (`INCR` + `PEXPIRE`, atomic, multi-instance safe).
- Applied per-route with route-specific budgets (e.g. checkout creation 30/min,
  webhooks 60/min, DLQ replay 10/min). Responds `429` with `Retry-After`.
- `TRUST_PROXY` must be enabled behind a reverse proxy that sets `X-Forwarded-For`.

## 6. Headers & transport

- Helmet security headers (CSP, HSTS, X-Content-Type-Options, ...).
- CORS allow-list from `CORS_ORIGINS`; requests from other origins are rejected.
- `x-powered-by` disabled; error bodies contain no stack traces.

## 7. Secure event publishing

- Producers validate payloads against the schema registry **before** writing the
  outbox row, and the relay re-validates before publishing.
- Messages are `persistent`, exchanges/queues are `durable`; the broker is the
  only write path (no service talks to another service's DB).
- Correlation/causation ids make cross-service audit trails possible.

## 8. Secrets & configuration

- All configuration enters via environment variables, validated by Zod at boot;
  the process exits with a clear message if anything is missing/malformed.
- `.env` is git-ignored; only `.env.example` is committed.
- docker-compose fails fast (`${VAR:?}`) when `JWT_SECRET`/`WEBHOOK_SECRET` are
  unset.
- Production recommendations:
  - never run `JWT_SECRET`/`WEBHOOK_SECRET` in repo or image; inject via
    Vault / AWS Secrets Manager / Docker secrets;
  - terminate TLS at the reverse proxy (proxy must set `X-Forwarded-Proto`);
  - switch JWT to RS256/EdDSA with rotated keys;
  - per-service DB users with least privilege (already in the init script);
  - broker auth: RabbitMQ user/password (already required), add client certs/TLS
    for non-local deployments;
  - Redis with `requirepass` and TLS when reachable beyond localhost.

## 9. Container hardening

- Non-root user (`USER node`), `read_only: true` rootfs, `tmpfs /tmp`.
- `security_opt: no-new-privileges`, `cap_drop: ALL`, healthchecks.
- Multi-stage builds; the runtime image contains only production `node_modules`,
  compiled `dist`, and migrations — no source maps/toolchain.
