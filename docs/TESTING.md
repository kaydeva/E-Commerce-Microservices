# Testing strategy

## 1. Unit tests (`npm test`, Jest + ts-jest)

Pure logic is extracted so it can be tested without infrastructure:

| Suite | Covers |
|---|---|
| `shared/utils/money.test.ts` | dollar↔cents conversion, no float drift, rejects invalid input |
| `shared/utils/crypto.test.ts` | HMAC signature round-trip, tampered/stale/wrong-secret rejection, constant-time compare |
| `shared/events/envelope.test.ts` | envelope identity fields, schema validation at publish, poison-message detection, version resolution |
| `order/state-machine.test.ts` | every transition incl. all out-of-order cases (see `docs/OUT_OF_ORDER.md`) |

Run all: `npm test` (root runs every workspace's tests).

## 2. Integration / E2E (`npm run e2e`)

Requires the full stack: `docker compose up -d --build`. The script
(`scripts/e2e.mjs`) asserts the **real** system end to end:

1. **Health** — all five services respond.
2. **Happy path** — POST checkout → signed webhook → order becomes `paid`,
   checkout becomes `paid`.
3. **HTTP idempotency** — replaying `POST /checkouts` with the same
   `Idempotency-Key` returns the same checkout; no duplicate rows.
4. **Webhook signature** — valid signature accepted; tampered and forged
   signatures rejected with `401`.
5. **Webhook dedup** — the same gateway event delivered twice still produces
   exactly one order and one payment.
6. **Out-of-order** — `payment.completed` is published to the broker *before*
   `checkout.created`; the order still converges to `paid` with items.
7. **Dead letters** — a schema-invalid event exhausts the retry ladder (1s→5s),
   is captured in `dead_letters`, and the replay API republishes it.
8. **Notifications** — rows are written for every consumed event.

Exit code is non-zero on any assertion failure (CI-friendly).

## 3. Manual verification tooling

- `npm run token -- <userId> <email> <role>` — mint JWTs for curl/Postman.
- RabbitMQ management UI on `http://localhost:15672` — inspect queues, retries,
  dead-lettered messages.
- Per-service `/health` endpoints for orchestrator readiness probes.

## 4. CI suggestion

```yaml
# .github/workflows/ci.yml (sketch)
- npm ci
- npm run typecheck
- npm test
- docker compose up -d --build
- npm run e2e
```

## 5. Known limits & future work

- No contract tests yet (e.g. Pact) between services; the Zod schema registry
  in `shared/` is the seam to add them.
- No load test harness yet — a k6/JMeter scenario should assert the retry
  ladder under concurrency.
- Failure injection (kill a consumer mid-transaction) is covered conceptually
  by the transaction inventory in `docs/CONSISTENCY.md` but not yet automated.
