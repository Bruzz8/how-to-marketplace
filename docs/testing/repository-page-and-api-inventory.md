# HOW TO? — Repository Page and API Inventory

**Baseline:** `main` commit `d61ea1fc958329c6f797214f30f4e8097a5e6418`  
**Related status matrix:** [Original platform frontend/backend completion audit](./platform-feature-status-audit.md)

This inventory is based on the complete tracked source tree, not assumptions based on database tables.

## Frontend routes found in `frontend/src/App.jsx`

| Route | Component / behavior found | Status |
|---|---|---|
| `/` | Public homepage | Implemented; final SEO/content/accessibility review remains |
| `/catalogue` | Public product catalogue | Implemented; advanced discovery features remain |
| `/products/:slug` | Public product details | Implemented; purchase action is not connected to checkout |
| `/sign-in` | Neon Auth sign-in | Implemented; live role-routing tests remain |
| `/sign-up` | Neon Auth sign-up | Implemented for platform accounts; not a customer purchase account |
| `/verify-email` | Email verification flow | Implemented; provider delivery/configuration must be live-tested |
| `/forgot-password` | Password reset request | Implemented |
| `/reset-password` | Password reset completion | Implemented |
| `/account` | Authenticated account/profile connection | Implemented; live account-role edge cases remain |
| `/creator/onboarding` | Creator application | Implemented |
| `/creator/dashboard` | Creator overview | Partial: current product/sales/balance/payout summary only; no payout actions, full analytics or profile/settings suite |
| `/creator/tutorials` | Tutorial draft and lesson editor | Partial: text lessons and trusted submission; no media, full version/pricing/publish lifecycle |
| `/admin` | Admin overview and current review tools | Partial: creator/product review, basic company product creation, overview and financial summaries; no complete commerce, payout, customer-support or settings operations |
| `*` | Not-found page | Implemented |

### Frontend pages/workflows not found as routes/components

- Customer checkout and payment return/result pages.
- Customer email-link request, token exchange and customer library.
- Protected reader for purchased tutorial/e-book versions.
- Product preview/authoring for rich media.
- Company product editor, version manager and publishing controls.
- Creator payout setup, withdrawal request and payout history actions.
- Admin order detail, payment exception, payment-dispute and payout management.
- Support ticket centre and message thread.
- Notification centre/preferences.
- Reviews, ratings, reports and takedown screens.
- Legal/consent/privacy request pages.
- Language/locale selector and localized storefront.
- Analytics/report builder and export pages.

## Backend HTTP routes found

| Mounted prefix | Implemented endpoints | What is still missing |
|---|---|---|
| `/api/auth` | `GET /me`, `POST /email-preflight` | No marketplace customer access-link endpoints; account verification/password reset are handled by Neon Auth client/provider rather than app API |
| `/api/creators` | `POST /onboarding`, `GET /dashboard` | Creator payout setup/actions, complete profile/settings and creator reports |
| `/api/creators/tutorials` | `GET /categories`, `GET /`, `POST /`, `POST /:productId/submit`, lesson create/read/update | Product metadata editing, version lifecycle, pricing, media uploads, publication/archive lifecycle |
| `/api/admin` | `GET /overview`, creator application queue/review, product moderation queue/review | Order/payment operations, externally raised payment disputes, payout operations, support ticket operations, user/access administration, notification management, settings/legal operations |
| `/api/admin/company-products` | `GET /categories`, `GET /`, `POST /`, `POST /:productId/lessons` | Product/lesson edit/delete, media, preview, version/pricing management, publish/unpublish/archive |
| `/api/catalogue` | `GET /`, `GET /categories`, `GET /:slug` | Checkout, reviews, recommendations, advanced discovery and customer library |
| `/api/health` | Basic API health | Operational readiness, dependency checks and alerting |
| `/api/health/database` | Database connectivity check | Monitoring/alerting and recovery workflow |

No HTTP route was found for checkout creation, Paystack webhook processing, order confirmation, purchase/access-token exchange, protected lesson delivery, customer library, payouts, support tickets, product reviews, notifications, privacy requests or media upload/delivery.

## Backend services and middleware found

- Neon Auth JWT verification, application user synchronization and role/permission checks.
- Email syntax/domain/disposable-domain preflight validation.
- Paystack transaction initialization and verification helpers, plus legacy and timestamped signature-verification helpers. **These are provider utilities, not a checkout or webhook application workflow.**
- Purchase email templates/outbox worker. **There is no completed paid-order fulfilment caller that creates entitlements and enqueues the email.**
- Database migration runner and migration preflight checks.
- Express Helmet, configured CORS, JSON body-size limit and centralized safe error responses.
- A simple in-memory rate limiter only on email-preflight. It is process-local and does not protect the wider API or coordinate across instances.

## Database design exists, but application workflow is missing

Migrations include schemas for commerce/access, creator finances/payouts, reviews/trust, notifications/support, admin governance/legal documents, analytics/reporting, internationalization, security/privacy and file-scanning/audit. These are **schema foundations only** where no corresponding service, route, screen, worker or test exists.

In particular, schema existence must not be reported as implementation of:
- orders/payments/purchases/access tokens;
- creator/platform ledger postings and payouts;
- reviews, moderation reports and copyright complaints;
- notifications and support conversations;
- privacy requests and consent management;
- analytics event collection/rollups/report exports;
- exchange-rate ingestion and localized content management;
- upload scanning and protected media access.

## Automated test coverage found

The tracked backend test directory contains:
- `api.test.js`
- `emailValidation.test.js`
- `paystack.test.js`
- `purchaseEmail.test.js`

CI also runs backend checks/migration preflight and the frontend production build. There are no tracked browser end-to-end tests or full purchase/reader/payout workflow tests in the audited tree.

## Status corrections and caveats

- The email-preflight endpoint has a basic in-memory limiter; rate limiting is therefore **partial**, not wholly absent.
- The creator dashboard does display sales, payout aggregates and ledger-derived balance summaries, but payout processing and withdrawal actions do not exist.
- The admin dashboard displays permission-scoped operational/financial summaries, but those summaries do not constitute full order, externally raised payment-dispute or payout operations.
- Neon Auth sign-up/sign-in pages are for platform identities; they do not contradict the agreed no-password customer purchase/access model.
- A green CI build proves the checks that CI runs, not that missing routes/screens or live third-party workflows work.
