# Roadmap: public API, customer websites and phone access

Status: PLAN ONLY. Nothing here is built. Start after production launch is stable (suggested: 2 to 4 weeks after go-live).
Written 11 Dec 2026. Revisit before starting; prices, plans and phone-platform rules change.

## 1. Goal
Let a business that does not need the whole system use only the parts it needs, from:
1. its own website or online shop (connected by API),
2. its staff's phones (POS, inventory and finance only),
3. other software it already uses (accounting, delivery, etc.).

## 2. Who uses it (decides everything else)
| Consumer | Example | How it signs in |
|---|---|---|
| A. Customer website backend | Shop site reads products and stock, sends orders | API key (server to server) |
| B. Customer website browser | Public product page showing live catalog | Read-only "publishable" key locked to their domain |
| C. Staff on a phone | Cashier sells, owner checks sales and cash | Normal sign-in (existing accounts, licences and roles) |
| D. Other software | Accounting export, courier | API key with narrow scopes, or webhooks |

Key insight: C needs no new API. It is a lighter phone screen over what already exists. A, B and D need the new API.

## 3. Principles
1. One door: every outside request enters through `/api/v1` and one authentication function.
2. Least privilege: a key can only do what its scopes say, for one organization.
3. The server decides money: prices, totals, stock and tax always come from the database, never from the caller.
4. Respect the business model: engines not licensed, expired trials and locked accounts are refused.
5. Boring and standard: REST, JSON, OpenAPI document, signed webhooks. Easy for any developer.

## 4. Decisions weighed

### 4.1 Authentication
| Option | For | Against | Verdict |
|---|---|---|---|
| API keys (hashed, scoped) | Simple for developers, easy to revoke, fits server to server | Must be kept secret by the customer | USE for A and D |
| Publishable read-only key + allowed domains | Lets a public page show live catalog without a backend | Read-only and rate limited only; never for orders | USE for B |
| OAuth 2 for third-party apps | Needed only if outside developers build apps for many customers | Large effort, not needed yet | LATER (only if a marketplace appears) |
| Staff sign-in (Supabase JWT) | Already built, already enforces roles and engine licences | Not suitable for websites | USE for C |

### 4.2 API style
REST + JSON with versioned paths (`/api/v1`) and an OpenAPI file. GraphQL and tRPC rejected: more moving parts, harder for non-expert customers, no clear gain.

### 4.3 Where it runs
| Option | Verdict |
|---|---|
| Next.js route handlers in this repo (Vercel) | CHOOSE: same codebase, same deploys, reuses existing billing and engine logic, one place to secure |
| Supabase Edge Functions | Possible later for webhook delivery; splits logic across two places now |
| Separate API service | Over-engineering at this stage |

### 4.4 How data is protected (most important decision)
The existing screens rely on row-level security (RLS) with the signed-in user. API keys have no user, so server code would use the admin database client, which bypasses RLS. That is the biggest risk of this project: one missing filter could expose another organization's data.
Options:
- (a) Admin client with a single required wrapper `orgScoped(orgId)` and automated cross-tenant tests. Simple, common, but relies on discipline.
- (b) Each key gets a "machine user" with an `org_users` row and a short-lived signed token, so RLS applies unchanged. Strongest, but needs careful key handling and testing against Supabase's token signing setup.
- (c) Database functions (RPC) per operation, each taking the org from the verified key and checking inside the database.
RECOMMENDATION: start with (a) plus (c) for the money-moving operations (creating an order, creating an invoice), which also makes them transactional. Add a lint rule that forbids using the admin client directly inside `/api/v1`. Re-evaluate (b) if the API grows. Tenant-isolation tests are a release blocker.

### 4.5 Rate limiting
Options: Vercel firewall rules, database counters, Upstash Redis rate limiter. RECOMMEND Upstash (works well with Vercel, cheap, accurate per key) with limits stored per key. Requires a paid Vercel plan anyway (Hobby is non-commercial).

### 4.6 Webhooks out
Outbox table written in the same transaction as the event, a cron or queue worker delivers it, signed with HMAC and a timestamp, retried with backoff, delivery log visible to the customer. Never call the customer's server inside the user's request.

### 4.7 Safe retries
`Idempotency-Key` header on every POST (orders, invoices, payments) so a website retry never double-sells.

### 4.8 Phone approach
| Option | Offline | Camera barcode | Thermal printer | Store listing | Effort |
|---|---|---|---|---|---|
| Installable web app (PWA), already partly in the app | Limited | Works on Android, patchy on iPhone | Android Chrome only | No (Android possible via wrapper) | Low |
| Capacitor wrapper around the same web app | Same as web unless added | Good (plugins) | Good (Bluetooth plugins) | Yes, Google Play; App Store accepts only with real native features | Medium |
| React Native / Expo rewrite of key screens | Best, if built for it | Best | Best | Yes | High |
RECOMMENDATION: Phase 1 a phone mode in the web app (see section 7). Phase 2 a Capacitor app if customers want Play Store presence, scanning or printing. Only build a native app if offline selling becomes a core promise.

### 4.9 Offline selling (separate decision, large)
Shops with unreliable internet will ask for it. It needs a local queue on the phone, sync, and rules for stock conflicts and receipt numbering. Treat as its own project with its own scoping; do not promise it as part of the API work.

## 5. What the API offers (version 1)
All paths under `/api/v1`. Every response has an organization-scoped result only.

Inventory (`inventory:read`, `inventory:write`)
- GET /products, GET /products/{id}, GET /stock-levels, GET /warehouses
- PATCH /products/{id}/stock (write scope, logged)

POS and orders (`pos:read`, `pos:write`)
- POST /orders (website order: validates stock, prices from database, reserves or deducts stock in one database transaction)
- GET /orders, GET /orders/{id}, POST /orders/{id}/cancel

Customers (`customers:write`): PUT /customers (create or update by phone or email)

Finance (`finance:read`, `finance:write`)
- GET /invoices, POST /invoices, GET /invoices/{id}/pdf, GET /balances

Payments (phase 3): POST /orders/{id}/pay/mpesa-stk using the organization's own M-Pesa settings. Needs its own risk review.

Webhooks out: `order.created`, `order.paid`, `stock.low`, `invoice.created`, `invoice.paid`.
Housekeeping: cursor pagination, filter by updated_since, consistent error format, request IDs, `/api/v1/me` showing the key's scopes and limits.

## 6. Data model (new tables, all RLS on, founder and org-admin policies)
- `api_keys`: id, org_id, name, prefix, key_hash (SHA-256 of a long random key), scopes[], mode (test/live), allowed_origins[], rate_limit, created_by, last_used_at, expires_at, revoked_at
- `api_request_log`: key_id, org_id, method, path, status, duration, ip, created_at (retention 30 to 90 days)
- `webhook_endpoints`: org_id, url, events[], secret, active
- `webhook_deliveries`: endpoint_id, event, payload, status, attempts, next_attempt_at, last_error
- `idempotency_keys`: key_id, idempotency_key, request_hash, response, created_at
- `external_orders` (or a `source` column on orders): where the order came from

## 7. Phone mode (no new API needed for staff)
- A phone layout limited to three tabs the user is licensed for: Sell (POS), Stock (inventory), Money (finance summary, invoices).
- Reuses staff sign-in, roles, engine licences and the 10-minute session window.
- Uses the existing install-to-home-screen setup; add a phone start page and engine-filtered navigation.
- Owner view: daily sales, cash position, low stock, approvals.

## 8. Security checklist (release blockers marked *)
- Keys: long random, shown once, hashed, prefix visible, rotation with overlap, revoke anytime. Prefix chosen to be recognised by secret scanners.
- * Cross-tenant tests: key from org A can never read or write org B, on every endpoint.
- * Engine licence, trial lock and subscription status checked on every call.
- * Server computes prices, tax and totals; ignores any price sent by the caller.
- * Input validation (schemas) and size limits on every endpoint.
- Rate limits per key and per IP; stricter on writes.
- Publishable keys: read-only, allowed domains enforced, no customer personal data returned.
- Request log and an owner-facing key usage page; alert on unusual spikes.
- Webhook signatures with timestamp to prevent replay.
- Data protection: the API exposes customers' personal data. Update terms and privacy policy and the data-processing terms for Kenya's Data Protection Act 2019 and any other markets. Get legal review (this plan is not legal advice).

## 9. Packaging and pricing (to decide with the business)
Options: API included in top packages; or paid add-on by monthly request volume; or tied to the Automation engine. Free tier with low limits helps onboarding. A ready-made storefront template (built on the API) is a separate paid or bundled service. A full website builder is out of scope.

## 10. Phases and rough effort
Estimates are rough, assume one developer working with Claude, and exclude customer onboarding.
| Phase | Scope | Rough effort |
|---|---|---|
| 0 | Decisions in this document, pricing choice, legal check | 2 to 3 days |
| 1 | api_keys table and screen, auth function, rate limit, read-only products and stock, docs page, tenant tests | 1 to 2 weeks |
| 2 | Orders endpoint (database function), idempotency, outgoing webhooks with retries, request log screen | 2 to 3 weeks |
| 3 | Finance endpoints, M-Pesa payment for orders, OpenAPI file and sample website | 2 to 3 weeks |
| 4 | Phone mode (can run in parallel with 1 to 3) | 1 to 2 weeks |
| 5 | Capacitor app for Play Store, scanner and printer plugins | 2 to 4 weeks |
| 6 | Storefront template for customers who have no developer | 3 to 5 weeks |
| Separate | Offline selling | scope separately, large |

## 11. Risks
1. Tenant data leak through the admin client (mitigation in 4.4, tests).
2. Overselling when two orders arrive at once (stock decrement inside one database transaction with row locking).
3. Abuse or scraping of public endpoints (rate limits, publishable keys without personal data).
4. Support load from customers' developers (good docs, sandbox organization, test keys).
5. Scope creep into a website builder or marketplace.
6. Payment fraud and reconciliation on website orders (start with pay-on-pickup or manual confirmation, add STK push later).

## 12. Open questions to answer before Phase 1
1. First real use case: a retail customer's online shop, or staff phone access? (decides Phase 1 vs Phase 4 order)
2. Is API access free, add-on or top-package only?
3. Do customers need to take online payments in phase 2, or is "order placed, pay later" enough at first?
4. Which markets and data-protection terms apply?
5. Will you or the customers build the websites?

## 13. Recommended path
Launch first. Then: Phase 0, Phase 1 and Phase 4 together (so a customer sees value quickly: catalog on a website and a phone view for staff), then Phase 2, then 3, then decide on 5 and 6 from real customer demand.
