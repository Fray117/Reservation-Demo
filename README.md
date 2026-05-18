# Seat Reservation Platform

Simulate seat-reservation system with following features:

- 3 seats
- Email/password auth
- Stripe test-mode checkout
- Webhook-confirmed reservations with honor-payment policy

**Evaluation focus**: engineering judgment, trade-offs, operational awareness, and edge-case handling — not feature completeness.

---

## Quick Start

```bash
# 1. Install dependencies
pnpm install

# 2. Set up environment
cp apps/api/.env.example apps/api/.env
# Fill in DATABASE_URL, BETTER_AUTH_SECRET, STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET

# 3. Apply schema + seed 3 seats
pnpm db:push
pnpm --filter api run db:seed

# 4. Run dev servers (api :3001, web :3000)
pnpm dev

# 5. Forward Stripe webhooks (separate terminal)
stripe listen --forward-to localhost:3001/api/webhooks/stripe
```

Test card: `4242 4242 4242 4242`, any future expiry, any CVC.

You also could test for other card for disputed scenario.

---

## Architecture

```
Browser ──── Vite dev (3000) ──── /api/* ──── NestJS (3001) ──── Postgres
                                                    │
                                         ┌──────────┼──────────────────────┐
                                         │          │                      │
                                   /api/auth/*  /api/seats*         /api/webhooks/stripe
                                   BetterAuth   list + hold         verify sig → confirm
                                   (90d cookie) FOR UPDATE          idempotent (event.id)

Stripe (test) ──── webhook ──── /api/webhooks/stripe
```

### Auth flow

1. `POST /api/auth/sign-up/email` → bcrypt hash, Prisma User/Account row, 90-day session cookie
2. `POST /api/auth/sign-in/email` → validate, issue session
3. All protected endpoints verify session via BetterAuth `getSession()` before every request

### Seat selection flow

1. `GET /api/seats` → lazy-expire stale holds, return live status
2. `POST /api/seats/:id/hold` → `BEGIN; SELECT … FOR UPDATE; UPDATE status=pending heldUntil=NOW()+3m; COMMIT`
3. `POST /api/checkout` → verify user owns hold → extend to 30 min → create Stripe Checkout Session → `COMMIT` → return URL (Stripe call outside transaction)
4. Browser redirects to Stripe

### Payment + webhook flow

1. Stripe calls `POST /api/webhooks/stripe`
2. Verify `stripe-signature` (rejects spoofed webhooks → 400)
3. Dedup: insert `ProcessedEvent(eventId)` — unique constraint, duplicate → 200 immediately
4. `checkout.session.completed`: lock seat row (`FOR UPDATE`), confirm or apply honor-payment policy
5. Success page polls `GET /api/reservations/by-session/:id` until `status=confirmed`

---

## Trade-offs

### Why Postgres locks instead of Redis

`SELECT … FOR UPDATE` inside a Postgres transaction support locking natively. Easily fight race condition:

- Postgres queues the second behind the first
- Second sees `pending` and returns 409.

For this kind of scale, Redis would only over engineer and add extra unnecessary complexity.

### Why no queues (BullMQ / Redis Streams)

Webhook idempotency is handled on `ProcessedEvent` table with Stripe's `event.id` constraint. Whenever Stripe retries on 5xx — we just return 200 on duplicate. Again, with this kind of scale, queue only add extra complexity without significant difference.

### Honor-payment policy reasoning

Payment is more trusted than our lock state. If a user's hold expires while they're completing Stripe's checkout (clock skew, slow connection, Stripe latency), refusing payment would be the wrong UX and a real money problem. Instead, we grant the seat if it's still available when the webhook fires. If it was claimed by another user in the window, refund the late payer and flag `needs_manual_review`. This matches how most ticketing systems handle edge timing.

### 3-minute hold reasoning

Short enough that inventory isn't blocked for long by abandoned browsers; long enough for a user to read the seat info and decide. Checkout extends to 30 minutes to match Stripe Checkout Session expiry. Both are lazy-expired on next read — no background job needed at this scale.

---

## Known Cases Handled

| #   | Case                                            | How                                                                                           |
| --- | ----------------------------------------------- | --------------------------------------------------------------------------------------------- |
| 1   | Two users race for same seat                    | `SELECT … FOR UPDATE` serializes; second sees `pending` → 409                                 |
| 2   | Tab closed mid-selection                        | 3-min `held_until` TTL; lazy cleanup on next `GET /seats`                                     |
| 3   | Tab closed mid-checkout                         | 30-min `held_until`; same lazy cleanup                                                        |
| 4   | Webhook fires before `/success` redirect        | DB is truth; success page polls, never self-confirms                                          |
| 5   | Webhook after hold expired (honor-payment)      | Seat granted if still available; else refund + `needsManualReview`                            |
| 6   | Stripe retries webhook                          | Idempotent: dedup by `event.id` in `ProcessedEvent`, return 200 on dup                        |
| 7   | Double-click "Pay"                              | Client button disabled + Stripe idempotency key `checkout-{seatId}-{userId}-{heldUntilEpoch}` |
| 8   | Spoofed webhook                                 | `stripe-signature` verification → 400                                                         |
| 9   | Clock skew                                      | Never trust client time; all TTL math uses Postgres `NOW()`                                   |
| 10  | Long DB transaction holds connection            | Stripe called only after transaction commits                                                  |
| 11  | Payment success, DB write fails                 | Webhook retries (idempotent); confirmation re-runs safely                                     |
| 12  | Session hijacking                               | httpOnly + Secure + SameSite=Lax cookie                                                       |
| 13  | Checkout Session expired, webhook still arrives | Honor-payment policy covers it                                                                |
| 14  | Refund API fails after double-book              | Log + alert; `needsManualReview=true`; no silent swallow                                      |
| 15  | Dispute / refund after confirmation             | `charge.refunded`/`charge.dispute.created` → seat released                                    |
| 16  | Race between hold expiry and new claim          | `FOR UPDATE` + `heldUntil < NOW()` check is the only valid claim path                         |
| 17  | Concurrent webhooks same session                | Idempotency table unique constraint; second throws P2002 → 200                                |
| 19  | `heldUntil` NULL on pending seat                | DB CHECK constraint: `status='pending' → heldUntil IS NOT NULL`                               |

---

## What Would Change for Production

- **Observability**: structured JSON logging (Pino), distributed traces (OpenTelemetry), Prometheus metrics on seat state transitions
- **Rate limiting**: auth endpoints (`/api/auth/sign-in`) and checkout (`/api/checkout`) via NestJS `ThrottlerModule`
- **Background reconciliation**: cron comparing Stripe dashboard ↔ DB `confirmed` reservations; flag mismatches
- **Webhook queue**: move handler behind BullMQ/SQS for guaranteed processing and dead-letter handling at scale
- **Multi-region**: read replicas for `GET /seats`; write primary only for hold/confirm; `FOR UPDATE` always to primary
- **Seat hold cleanup**: at scale, lazy expire on read isn't enough — add a lightweight scheduled job to bulk-expire stale holds
- **Email notifications**: confirm email on reservation success; `@nestjs/mailer` or Resend
- **Monitoring**: alert on `needsManualReview=true` rows; PagerDuty integration for refund failures
