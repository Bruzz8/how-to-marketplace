# HOW TO? — Original Platform Design: Frontend & Backend Completion Audit

**Audit baseline:** `main` at merge commit `d61ea1fc958329c6f797214f30f4e8097a5e6418` (6 December 2026)  
**Purpose:** Preserve the originally agreed HOW TO? product scope and distinguish implemented code from database design, partial work, and missing application workflows.

## Status legend

- **[x] Implemented in repository:** relevant code exists. This is not automatically proof of live end-to-end operation.
- **[~] Partial:** some of the feature exists, but important user-facing, backend, security, or integration work is missing.
- **[ ] INCOMPLETE:** no complete implementation was found in the audited repository.
- **[?] Verify live:** code exists but requires a real configured environment, database, browser, or provider test.

A database table, migration, documentation page, placeholder button, or passing build alone does not qualify a feature as complete.

## 1. Original product definition

HOW TO? is a global digital knowledge marketplace operated by **YB TECH COMPANY**. It sells:
- Company-created e-books and tutorials.
- Products submitted by independent external creators.
- Practical learning material using text, screenshots/images, and video.

Visitors can browse without signing in. Customers do not need a conventional customer password account: purchase access is delivered through secure verified-email links. A customer receives lifetime access to the exact product version purchased; a later major version is a separate purchase. Paid content is intended to be viewed on-platform, without ordinary downloads. Browser screenshot prevention cannot be guaranteed.

Initial payment provider: Paystack. Storefront may display local-currency equivalents, but checkout must use a currency actually supported by the merchant/provider configuration. Processing fees are disclosed to and paid by the customer. Creator revenue policy: **80% creator / 20% HOW TO?**, with purchases treated as final and no refunds offered after payment.

## 2. Public storefront and discovery

| Requirement | Frontend | Backend | Audit finding |
|---|---|---|---|
| Public homepage, product explanation and company identity | [~] | N/A | Homepage exists; final content/SEO/legal polish and live review remain. |
| Browse catalogue without login | [x] | [x] | Public catalogue page and API exist. |
| Search products | [x] | [x] | Search exists in catalogue query. |
| Browse categories | [x] | [x] | Category selection and published-product category API exist. |
| Pagination | [x] | [x] | Implemented in catalogue. |
| Product detail page | [x] | [x] | Public detail and lesson outline exist; verify all display data and edge cases. |
| Product cover/media presentation | [~] | [~] | Product schema has a cover key, but complete upload, storage, optimization and delivery workflow is not established. |
| Product language and version/price display | [~] | [~] | Some fields are exposed; complete version history, localized display and pricing experience remain. |
| Sorting, advanced filters and recommendations | [ ] | [ ] | Not found as a complete feature. |
| SEO metadata, social sharing previews and sitemap | [ ] | [ ] | Not found as a complete implementation. |
| Responsive, accessible storefront verified on real devices | [~] | N/A | Responsive styles exist; full device and accessibility verification is outstanding. |

## 3. Company-owned product management

| Requirement | Frontend | Backend | Audit finding |
|---|---|---|---|
| Separate company catalogue from creator submissions | [x] | [x] | Dedicated company-product permission and admin workspace/routes exist. |
| Create company product draft | [x] | [x] | Implemented. |
| Add lesson content | [x] | [x] | Basic text lesson creation exists. |
| Edit product metadata and lessons | [~] | [~] | Full editing workflow is not established by the current company-product interface/routes. |
| Upload and manage images/video/files | [ ] | [ ] | Full secure media workflow missing. |
| Preview complete product as a learner | [ ] | [ ] | Not found. |
| Manage version history and major/minor/patch releases | [ ] | [~] | Version schema exists; complete version-management UI/API absent. |
| Set/change price and currency safely | [~] | [~] | Initial draft pricing exists; robust pricing/publishing workflow absent. |
| Publish, unpublish and archive company products | [ ] | [ ] | Full lifecycle controls not found. |
| Company products bypass creator moderation but still meet publication requirements | [~] | [~] | Separation exists; final publication workflow remains incomplete. |

## 4. Creator onboarding and creator studio

| Requirement | Frontend | Backend | Audit finding |
|---|---|---|---|
| Creator registration/application | [x] | [x] | Application flow and API exist. |
| Admin approval/rejection with reason | [x] | [x] | Review interface and endpoints exist. |
| Creator role assigned by trusted backend flow | [x] | [x] | Role assignment is implemented in onboarding logic. |
| Identity/KYC document collection and secure review | [~] | [~] | Database design includes creator documents; complete upload, verification, retention and review workflow not established. |
| Payout destination collection and verification | [ ] | [ ] | No complete creator payout onboarding found. |
| Creator agreement acceptance and versioned records | [ ] | [ ] | Not found as a complete workflow. |
| Creator dashboard | [x] | [~] | Dashboard exists; not all creator operations and real metrics are implemented. |
| Create tutorial/product drafts | [x] | [x] | Implemented. |
| Add/edit lesson text | [x] | [x] | Basic text lesson workflow exists. |
| Add screenshots, downloadable source assets or video through protected media pipeline | [ ] | [ ] | Not found as a complete workflow. |
| Submit tutorial and moderation review | [x] | [x] | Submission/review paths exist. |
| Trusted creator policy: once creator is approved, future content does not require repeated manual review | [x] | [x] | The trusted-creator submission policy is represented in code. |
| Creator can edit rejected/draft work and see feedback | [~] | [~] | Some state handling exists; full end-to-end review/resubmission behavior requires verification. |
| Set product price, release notes and publication state | [ ] | [ ] | Full creator pricing/version/publication workflow missing. |
| Creator product analytics and sales reports | [~] | [~] | Dashboard shell exists; complete creator-scoped sales, conversion and earnings reports not established. |

## 5. Customer checkout, payment and order lifecycle

| Requirement | Frontend | Backend | Audit finding |
|---|---|---|---|
| Customer purchase without creating a password account | [ ] | [ ] | Agreed architecture is email-link access; purchase flow is not implemented. |
| Checkout summary and order review | [ ] | [ ] | Missing. |
| Server derives price/product/version from trusted database records | [ ] | [~] | Paystack provider helper exists, but no checkout route orchestrates trusted order creation. |
| Display local-currency equivalent and explain actual checkout currency | [ ] | [~] | Currency schema/helper foundation exists; full storefront/checkout behavior absent. |
| Disclose processing fee paid by customer | [ ] | [ ] | Missing from checkout. |
| Initialize Paystack checkout | [ ] | [x] | Provider helper exists; no customer-facing checkout integration. |
| Verify transaction server-side against provider | [ ] | [~] | Provider verification helper exists; no order-specific reconciliation workflow. |
| Verify signed webhook and preserve raw request bytes | N/A | [~] | Signature helper exists; webhook HTTP route/raw-body integration is absent. |
| Idempotent webhook event processing | N/A | [ ] | No webhook processing route/service found. |
| Validate amount, currency, reference, status and customer/order association | N/A | [ ] | No complete payment fulfilment orchestration. |
| Handle pending, failed, abandoned, duplicate and delayed payments | [ ] | [ ] | Missing. |
| Customer order confirmation/status page | [ ] | [ ] | Missing. |
| Reconciliation and payment exception operations | [ ] | [ ] | Missing. |

## 6. Purchase access and protected learning experience

| Requirement | Frontend | Backend | Audit finding |
|---|---|---|---|
| Secure purchase confirmation email | [ ] | [~] | Email outbox/template/worker foundation exists; no verified payment-to-entitlement trigger. |
| Secure email access link issuance and delivery | [ ] | [ ] | No complete token issuance/exchange/access route found. |
| Hash tokens at rest, expiry, rotation and revocation | [ ] | [~] | Access-token schema exists; secure operational implementation absent. |
| Customer library / purchased products page | [ ] | [ ] | Missing. |
| Protected on-platform reader | [ ] | [ ] | Missing. |
| Exact purchased-version entitlement enforcement | [ ] | [ ] | Schema foundation exists; no reader/access enforcement route. |
| Protect lesson media and avoid public storage URLs | [ ] | [ ] | Missing complete media authorization/delivery pipeline. |
| Prevent ordinary content downloads where technically possible | [ ] | [ ] | Reader and media protections not implemented. |
| Re-send/recover access link safely | [ ] | [ ] | Missing. |
| Customer access support and purchase history | [ ] | [ ] | Missing. |

## 7. Creator commission, ledger and payouts

| Requirement | Frontend | Backend | Audit finding |
|---|---|---|---|
| 80/20 creator/platform share | [ ] | [~] | Policy is agreed and finance schema exists; no payment-to-ledger posting workflow. |
| Immutable double-entry financial ledger | [ ] | [~] | Database design/migration exists; posting and reconciliation services not found. |
| Record order-item share snapshots | [ ] | [ ] | No completed commerce fulfilment workflow. |
| Separate balances by currency | [~] | [~] | Schema and some admin financial views exist; operational ledger not connected to paid sales. |
| Available, pending and reserved earnings | [ ] | [ ] | Full balance lifecycle absent. |
| Weekly scheduled payout processing | [ ] | [ ] | No scheduler/processor found. |
| Creator-requested early withdrawal subject to available balance/minimum threshold | [ ] | [ ] | Missing. |
| Payout destination verification | [ ] | [ ] | Missing. |
| Payout provider integration and transfer confirmation | [ ] | [ ] | Missing. |
| Failed payout recovery and traceability | [ ] | [ ] | Schema foundation only. |
| Creator payout history and statements | [ ] | [ ] | Missing. |
| Payment-provider dispute/chargeback response (if raised externally) | [ ] | [ ] | Not implemented; this is not a customer refund feature. |

## 8. Reviews, trust and legal operations

| Requirement | Frontend | Backend | Audit finding |
|---|---|---|---|
| No-refund purchase policy clearly disclosed before checkout | [ ] | [ ] | Policy is agreed; customer-facing disclosure and acknowledgement are not implemented. |
| Verified-purchase product reviews and ratings | [ ] | [ ] | Database design exists; application workflow missing. |
| Creator/product reports and complaints | [ ] | [ ] | Not found as a complete workflow. |
| Copyright infringement/takedown process | [ ] | [ ] | Missing. |
| Creator suspension and reinstatement workflow | [~] | [~] | Governance foundations exist; full operational UI/API and access effects need implementation/verification. |
| Terms, privacy policy and cookie controls | [ ] | [ ] | Not found as complete public legal pages/consent flows. |
| Creator marketplace agreement and tax/legal disclosures | [ ] | [ ] | Missing. |

**Purchase finality:** Once a customer pays for a product, the sale is final and the platform does not offer refunds. Do not build customer refund requests, admin refund approvals, refund processing, or refund-ledger reversal features. This does not remove the need to respond to a payment-provider or bank-initiated dispute/chargeback if one is raised externally.
 
## 9. Admin operations, analytics and support

| Requirement | Frontend | Backend | Audit finding |
|---|---|---|---|
| Admin authentication and permission-scoped dashboard | [x] | [x] | Implemented foundation. |
| Creator application review | [x] | [x] | Implemented. |
| Creator product moderation | [x] | [x] | Implemented. |
| Company product management | [x] | [x] | Partial create/lesson workflow. |
| Orders/payment operations | [~] | [~] | Dashboard references schema-backed metrics; no complete order/payment operations API. |

| Payout approvals/operations | [ ] | [ ] | Missing. |
| User/customer management and access support | [ ] | [ ] | Missing. |
| Audit trail | [~] | [~] | Audit writes and display exist for some actions; full coverage and review tools need verification. |
| Platform-wide real-data analytics | [~] | [~] | Some admin metrics/financial matrix exist; complete reliable analytics not established. |
| Creator-scoped analytics | [ ] | [ ] | Missing complete implementation. |
| Customer support ticket workflow | [~] | [~] | Database/dashboard references exist; complete ticket creation, assignment, replies and closure not found. |
| Background job health, retries and alerting | [~] | [~] | Purchase-email worker exists; generalized operational monitoring absent. |

## 10. Notifications, social channels and growth

| Requirement | Frontend | Backend | Audit finding |
|---|---|---|---|
| Purchase notification to company email `ybhowto@gmail.com` | N/A | [~] | Email outbox and worker exist; payment-confirmed enqueue integration is missing. |
| Customer purchase/access email | N/A | [~] | Template/infrastructure exists; no complete purchase-to-email trigger and secure access link. |
| Creator sale/earning/payout notifications | [ ] | [ ] | Missing. |
| Admin security, payment and moderation alerts | [ ] | [ ] | Missing complete notification system. |
| In-app notification centre | [ ] | [ ] | Missing. |
| Configurable Telegram/Instagram/Facebook links | [x] | N/A | Public footer links are configurable; this is not social automation. |
| Automated social publishing/marketing workflows | [ ] | [ ] | Not found. |
| Transactional email provider production configuration and delivery monitoring | [~] | [~] | Resend integration foundation exists; verified sending domain/provider credentials and production delivery checks remain. |

## 11. Internationalization, pricing and accessibility

| Requirement | Frontend | Backend | Audit finding |
|---|---|---|---|
| Country/currency/locale data model | N/A | [x] | Migration/design exists. |
| Currency formatting and minor-unit handling | [x] | [~] | Frontend money helper and schema exist; checkout and ledger integration incomplete. |
| Exchange-rate source, freshness and display disclosure | [ ] | [ ] | No complete rate service/UI found. |
| Language selector and translated UI/content | [ ] | [~] | Language fields/schema exist; translation/localization workflow missing. |
| Timezone-aware scheduling and receipts | [ ] | [ ] | Not implemented end-to-end. |
| Accessible forms, keyboard navigation, screen-reader feedback | [~] | N/A | Some semantic labels/status messages exist; full audit and remediation outstanding. |
| Mobile/tablet/desktop responsive behavior | [~] | N/A | Responsive styling exists; real-device verification and fixes remain. |
| Performance, caching, image optimization and content delivery | [ ] | [ ] | No complete production strategy found. |

## 12. Security, privacy and production readiness

| Requirement | Frontend | Backend | Audit finding |
|---|---|---|---|
| Neon Auth for creator/admin sessions | [x] | [x] | Auth integration exists; full live role-routing tests remain. |
| Customers use verified-email access rather than password accounts | [ ] | [ ] | Agreed architecture; access workflow not implemented. |
| Role/permission authorization | [x] | [x] | Middleware and protected routes exist; review every route/action. |
| Rate limits and abuse controls | [ ] | [ ] | No rate-limit middleware found in current source tree. |
| Secure file upload validation/scanning | [ ] | [ ] | Missing complete upload service. |
| Content/media authorization and signed delivery | [ ] | [ ] | Missing. |
| Privacy/data-subject request workflows | [ ] | [ ] | Schema/design foundation only; no user-facing process. |
| Security headers and CORS baseline | [x] | [x] | Helmet and configured CORS exist; production configuration review remains. |
| Request validation, safe errors and body limits | [~] | [~] | Some protections exist; broader endpoint coverage required. |
| Secrets and production environment configuration | [~] | [~] | Example env files exist; real production setup and rotation unverified. |
| Automated backend checks and frontend build | [x] | [x] | CI exists and latest main checks passed; coverage is not full E2E. |
| Browser-based end-to-end tests | [ ] | [ ] | Not found. |
| Monitoring, alerting, backups and restore drills | [ ] | [ ] | Not found as completed operational capabilities. |
| Production deployment, custom domain and HTTPS | [ ] | [ ] | Not verified/implemented in repository. |

## 13. Immediate incomplete work — implementation order

The following order respects dependencies and avoids building disconnected screens:

1. **Checkout and payment fulfilment (backend first):** inspect and use the existing commerce schema; create server-priced orders; initialize Paystack; add raw-body webhook route; verify provider transactions; idempotently confirm payment; handle failed/duplicate/retried events.
2. **Entitlements and secure email access:** create exact-version purchase records, hashed access tokens, safe token exchange/rotation/recovery, and enqueue customer/company purchase emails in the same successful fulfilment transaction.
3. **Customer frontend:** checkout review, provider redirect/return, payment result states, secure email-link access, customer library, and protected reader.
4. **Creator financial fulfilment:** post 80/20 ledger entries only after confirmed paid sales; available/pending/reserved balances; weekly payouts; eligible early withdrawals; failed payout recovery and history.
5. **Company and creator publishing:** full product/lesson editing, media upload, previews, versioning, pricing, submit/review/trusted creator rules, publish/unpublish/archive.
6. **Trust and legal operations:** disclose the no-refund policy before payment; handle externally raised payment disputes if necessary; support complaints, verified reviews and takedowns.
7. **Admin and creator analytics/support:** complete real-data role-scoped dashboards, order/payment/payout tools, support ticket lifecycle and audit coverage.
8. **Internationalization, security and launch quality:** supported currency/rate policy, localization, accessible responsive polish, rate limiting, media security, privacy/legal pages, E2E, monitoring, backups and deployment verification.

## 14. Completion rule

Keep every feature incomplete until all applicable layers are implemented and verified:
- Database schema/migration and data integrity.
- Backend API/service, authorization and validation.
- Frontend page/workflow and error/loading/empty states.
- Security, idempotency, privacy and failure recovery.
- Automated focused tests and CI.
- Live integration/browser/mobile verification where required.

**Do not enable live payments, announce a finished reader, or claim creator payouts are operational until their complete end-to-end flows have passed controlled tests.**

This audit is a repository-based implementation assessment, not a claim that the production database, payment account, email provider, or deployed site has been tested.
