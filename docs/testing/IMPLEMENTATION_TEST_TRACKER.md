HOW TO? MARKETPLACE — IMPLEMENTATION TEST TRACKER
Repository: Bruzz8/how-to-marketplace
Purpose: Track testing independently from implementation completion.
Rule: A feature may be [COMPLETE] in REMAINING_PLATFORM_WORK.txt while its
testing status remains [NOT TESTED] here. Change to [TESTED] only after the
listed focused tests pass. Record evidence, CI run/commit, and any manual
verification. Failed tests remain [FAILED] until fixed and rerun successfully.

STATUS DEFINITIONS
[NOT TESTED] Implementation is complete but the test has not been run.
[IN PROGRESS] Testing is currently underway.
[FAILED] One or more required checks failed; record the failure and fix it.
[TESTED] All listed focused checks passed. This does not automatically mean
         production credentials, external accounts, or live integrations are ready.

TEST QUEUE
1. [NOT TESTED] Product cover image upload, processing and optimized delivery.
   Required checks:
   - Valid supported image uploads succeed for an authorized product manager and an approved creator uploading to their own draft.
   - Unsupported formats, oversized files, corrupt files and spoofed MIME types
     are rejected safely.
   - Image dimensions and processing limits are enforced.
   - Generated optimized variants are valid and served with appropriate metadata.
   - Failed processing does not leave broken product records or orphaned assets.
   - Unauthorized users cannot upload, replace or delete product cover images; creators cannot upload to another creator's or a company-owned product.
   - Cover images appear on both catalogue cards and product detail pages.
   - Existing storefront and product-management pages render images responsively.
   Evidence/CI/manual notes: GitHub Actions run 47573988479 passed backend syntax checks, migration preflight, all 45 backend tests, and the frontend production build. Database-backed result ordering/filter verification and manual responsive/keyboard checks remain pending.


2. [IN PROGRESS] Advanced sorting, filters and recommendations.
   Required checks:
   - Search combines correctly with category, language, publisher, free/paid and currency filters.
   - Filter facets list only languages and currencies available on published public products.
   - Recommended ordering is based on actual paid order items, with publication/creation recency as the tie-breaker; no fabricated popularity values.
   - Newest, oldest and title sorting return stable, correctly ordered results.
   - Price sorting is rejected without a currency and compares products only within the selected currency.
   - Invalid sort values, invalid owner/price filters and array-valued query parameters return safe 400 responses.
   - Pagination totals match the active filters and no pending, unpublished, rejected or suspended products are exposed.
   - Product cover images remain visible on catalogue cards and product detail pages.
   - Storefront discovery controls work at mobile, tablet and desktop widths and are keyboard accessible.
   Evidence/CI/manual notes: pending.


3. [IN PROGRESS] Complete product-version and price presentation.
   Required checks:
   - Product detail returns only approved, published products and their published versions.
   - Every published version is listed in descending semantic-version order.
   - Selecting a version updates its displayed price and lesson outline together.
   - The exact selected version ID is available to the later checkout integration; no customer is led to believe a different version is being purchased.
   - Prices format correctly for zero-, two- and three-decimal ISO currencies using integer minor units.
   - Free products display as Free and paid prices display in the correct currency.
   - Missing or unpublished versions are never offered for selection.
   - Version selection remains usable with keyboard navigation and at mobile widths.
   Evidence/CI/manual notes: currency unit tests added in backend/test/money.test.js. New commits are not yet associated with a GitHub Actions run; database-backed product detail verification and browser/manual checks remain pending.

4. [IN PROGRESS] SEO metadata, canonical URLs, social previews and sitemap.
   Required checks:
   - Catalogue and product detail routes update title, description, canonical URL, Open Graph and Twitter metadata accurately.
   - Product share-preview HTML returns crawler-readable metadata without executing or reflecting untrusted HTML.
   - Social preview links redirect human visitors to the canonical product page while bots can read metadata.
   - Sitemap is valid XML and includes only approved, published products that have at least one published version.
   - Sitemap includes the canonical home/catalogue URLs and valid last-modified timestamps where available.
   - robots.txt is served from the public website origin and advertises the sitemap path; private account/admin routes are not indexed.
   - Production canonical URLs use the configured public site origin, not localhost or a preview host.
   Evidence/CI/manual notes: backend social-preview metadata escaping test added. Full CI for the latest commits, live database sitemap generation, crawler inspection and production-domain verification remain pending.

5. [NOT TESTED] Full accessibility audit and keyboard/screen-reader corrections.
   Required checks:
   - Global skip navigation moves keyboard users to the main landmark on home, auth, account, catalogue, product detail, creator, and admin routes, including loading and error states.
   - Every navigation landmark has an accessible name; the mobile menu exposes expanded state, controlled navigation and Escape dismissal.
   - Keyboard focus indicators remain visible and focusable targets are usable with keyboard alone.
   - Form fields and search controls expose accessible names; status and validation feedback are announced.
   - Product images have meaningful alternative text; decorative hero illustration is hidden from assistive technology.
   - Financial data table headers are scoped and its horizontal scroll region is keyboard accessible.
   - Reduced-motion preferences are respected and mobile navigation/touch targets meet the intended minimum sizing.
   - Run an automated accessibility engine (axe/WAVE) and manual screen-reader/keyboard checks across supported routes; record and resolve all critical/serious findings.
   Evidence/CI/manual notes: GitHub Actions run 47576537872 passed the new frontend accessibility smoke checks and production build; backend checks also passed. Automated smoke checks cover key landmarks, skip links, nav semantics, keyboard focus, reduced motion, selected labels and scrollable table. Full axe/WAVE and real screen-reader testing remain pending.

6. [NOT TESTED] Responsive verification on real mobile, tablet and desktop sizes.
   Required checks:
   - Verify at 320px, 360px, 390px, 640px, 720px, 850px, 1024px and 1440px viewport widths.
   - Home hero, navigation, creator band, footer and authentication screens have no unintended horizontal overflow.
   - Catalogue filters, cards, pagination and product detail version selector remain readable and operable.
   - Creator/admin dashboards collapse navigation and metric grids without clipping content.
   - Wide finance tables scroll within their labelled, keyboard-focusable region without widening the document.
   - Touch controls remain usable and text/content can wrap at narrow widths.
   - Check portrait and landscape orientation on an actual phone/tablet and a desktop browser; capture any remaining layout defects.
   Evidence/CI/manual notes: responsive-check.mjs added and wired into the frontend build. CSS includes tablet/mobile/narrow-phone breakpoints, fluid catalogue grids, contained media, scrollable tables and 320px spacing adjustments. GitHub Actions run 47576718456 has backend checks passing; frontend responsive/accessibility smoke checks and production build are pending. Real-device verification must be recorded separately.


7. [NOT TESTED] Company-owned product information and lesson editing.
   Required checks:
   - Product title, descriptions, language and active category save and reload correctly.
   - Only authorized company product managers can read or modify company-owned products.
   - Creators and customers cannot access company product administration routes.
   - Only draft company products with a draft latest version are editable.
   - Lessons can be created and existing lesson title, introduction and content updated.
   - Lesson ordering remains stable and product/lesson changes are recorded in the audit log.
   - Invalid IDs, lengths, empty content and inactive categories are rejected safely.
   - Failed writes roll back without partial product/category/lesson changes.
   Evidence/CI/manual notes: company product API route is covered by authentication smoke tests. Latest quality workflow run 47577046473 passed; authenticated role/permission and database-backed editing tests remain to be added/run.


8. [NOT TESTED] Company-owned lesson image, video and learning-file management.
   Required checks:
   - JPEG, PNG, WebP, MP4, WebM and PDF uploads are accepted within their per-type size limits.
   - Spoofed signatures, unsupported types, empty files and oversized files are rejected before storage.
   - Uploaded assets use private authenticated storage and are never exposed as public direct-download URLs.
   - Only authorized company product managers can attach/remove files on lessons belonging to editable company drafts.
   - Lesson media metadata and display order persist and reload accurately.
   - Removal deletes the stored asset and its database record; failures are surfaced without falsely reporting success.
   - Every upload/removal is auditable; creators and customers cannot use company media management endpoints.
   Evidence/CI/manual notes: protected route smoke tests passed in run 47577534518; latest media implementation commits are undergoing GitHub Actions checks. Cloudinary credentials and real media upload/delete verification remain pending.


9. [NOT TESTED] Customer-view preview for company-owned product drafts.
   Required checks:
   - Preview displays current draft title, short/full descriptions, cover, language, version price and lesson outline.
   - Preview updates after saved metadata, cover and lesson changes without exposing draft content publicly.
   - Missing cover, missing description, free/paid price and empty lesson states render accessibly.
   - Preview is available only to authorized company product managers and is not indexed or accessible through public catalogue routes.
   Evidence/CI/manual notes: preview component added to the protected company product editor. Automated frontend production build and role-based preview verification pending.


10. [NOT TESTED] Company-owned product version creation, editing and lifecycle.
   Required checks:
   - Version list is ordered by numeric semantic version, not string sorting.
   - New versions must be greater than every existing version; duplicates and invalid values are rejected.
   - Draft versions can be edited and archived; published/approved versions cannot be altered by these endpoints.
   - Release notes, price, currency and free/paid state persist and remain consistent.
   - Creating a later major version does not alter existing version records or exact-version customer entitlements.
   - A published product can receive a new draft version and that draft's lessons/media remain editable.
   - All version lifecycle actions are permission-checked and audited.
   Evidence/CI/manual notes: version CRUD/lifecycle endpoints and admin controls added; API auth smoke tests added. Latest full CI and database-backed lifecycle checks are pending.


11. [NOT TESTED] Company-owned product publish, unpublish and archive workflows.
   Required checks:
   - Publishing requires the latest semantic version, approved product status, active category, complete title/descriptions, cover image and at least one lesson.
   - Failed validation leaves product/version statuses unchanged and returns the missing requirements.
   - Successful publish atomically publishes the version and product, records timestamps and audit event.
   - Unpublish removes the product from public catalogue without deleting published versions or customer entitlements.
   - Archive is allowed only after unpublishing or while still draft; it preserves records and customer purchase history.
   - Creators/customers and unauthorized admins cannot use these company product lifecycle endpoints.
   - Frontend controls reflect server status and handle validation errors accessibly.
   Evidence/CI/manual notes: API authentication smoke tests added; latest publication implementation awaits full CI and database-backed lifecycle tests.


12. [NOT TESTED] Company product/version publishing validation.
   Required checks:
   - Unit tests cover all publishing requirements and whitespace-only/missing data.
   - Authenticated database integration verifies invalid publish attempts leave statuses unchanged.
   - Valid publish updates version and product atomically and creates an audit event.
   - Publishing a later major version leaves older published versions intact.
   - Unpublish/archive flows preserve purchase history and existing access.
   Evidence/CI/manual notes: pure validation tests and protected route tests added; CI and PostgreSQL-backed transaction tests pending.


13. [NOT TESTED] Creator agreement version display and acceptance.
   Required checks:
   - Authenticated applicants receive the latest published creator agreement in their preferred language, falling back to English.
   - Missing published agreement blocks onboarding safely; the UI explains that applications are unavailable until the owner publishes the approved text.
   - Onboarding rejects missing, stale, unpublished or wrong-document agreement IDs.
   - Acceptance is stored against the exact legal document version with user ID, context, timestamp, IP and user agent.
   - Creator application creation and acceptance record are committed in one transaction; failed onboarding does not leave orphan acceptances.
   Evidence/CI/manual notes: acceptance endpoint and onboarding transaction implemented; legal text must be owner-approved and published before end-to-end onboarding verification.


14. [NOT TESTED] Creator rich-media lesson authoring.
   Required checks:
   - Approved creator can attach/list/remove supported images, videos and PDFs only on their own current draft lesson.
   - Unsupported/spoofed/oversized/empty files are rejected before upload.
   - Storage uses private authenticated assets; no public direct download URL is exposed.
   - Other creators, non-creators and non-draft versions cannot read, upload or remove attached files.
   - Metadata ordering and audit events persist; failed storage/database operations do not falsely report success.
   Evidence/CI/manual notes: creator media endpoints and studio controls added; authentication smoke tests and live Cloudinary tests pending.


15. [NOT TESTED] Creator product pricing, versioning and publication.
   Required checks:
   - Creator can set free/paid pricing for only their own current draft version; invalid currencies and minor-unit prices are rejected.
   - New semantic versions can be created only after the previous version is published and must be strictly newer.
   - Draft version release notes/semantic label can be edited without changing published versions.
   - Publishing requires approved creator status, complete product metadata, cover, active category and at least one complete lesson.
   - Publishing a later version leaves earlier versions and exact-version customer entitlements intact.
   - Unpublishing hides the product from new customers without deleting existing purchase access.
   - Other creators, customers and unauthorized roles cannot change pricing or publication state.
   Evidence/CI/manual notes: creator pricing/version/publish APIs and studio controls implemented; focused CI and PostgreSQL integration tests pending. Merchant currency support is separately blocked on owner/provider verification.


16. [NOT TESTED] Creator rejection feedback and resubmission.
   Required checks:
   - Rejected creator dashboard returns and displays the stored rejection reason.
   - Applicant can reopen the application form with existing profile fields prefilled.
   - Resubmission requires acceptance of the current published creator agreement version.
   - Only rejected applications can be resubmitted; pending, approved and suspended applications cannot create duplicates.
   - Resubmission clears old review fields/reason, returns status to pending and records a new acceptance and audit event atomically.
   - Product-level rejection notes remain visible and the creator can revise/resubmit their draft under the trusted creator policy.
   Evidence/CI/manual notes: dashboard feedback, prefilled resubmission form and transactional resubmission branch implemented; database-backed workflow verification pending.


17. [NOT TESTED] Creator analytics and sales reporting.
   Required checks:
   - Dashboard is accessible only to the authenticated creator who owns the profile.
   - Product status counts and product-level paid sales match database order items.
   - Creator shares use immutable order-item snapshots and group strictly by currency.
   - Daily 30-day trend counts only paid orders and groups by day/currency without FX aggregation.
   - Ledger balances include posted transactions only and match account-level ledger calculations.
   - Payout history is creator-scoped and contains only that creator's payout records.
   - Empty datasets render honest empty states; no fabricated conversion, view or popularity metrics appear.
   Evidence/CI/manual notes: backend dashboard queries and creator performance panels added; latest CI and database comparison checks pending.


18. [NOT TESTED] Creator profile management and public presentation.
   Required checks:
   - Approved creator can update only their own public profile fields with validation and audit logging.
   - Non-approved creators cannot update profile details.
   - Public profile endpoint exposes only approved creators and excludes email, private account data and unpublished products.
   - Product attribution links to the correct public creator profile.
   - Profile page shows only published resources and accurate version prices; empty profile state is handled.
   Evidence/CI/manual notes: profile update API, dashboard form, public profile endpoint/page and product attribution added; CI and privacy/database checks pending.


19. [NOT TESTED] Creator suspension, reinstatement and access controls.
   Required checks:
   - Only administrators with creators.suspend can suspend/reinstate; reason and decision validation is enforced.
   - Only approved creators can be suspended; only suspended creators can be reinstated.
   - Suspension/reinstatement updates status, timestamps, reason and immutable audit record transactionally.
   - Suspended creators cannot edit, upload, publish, or access creator lesson authoring routes.
   - Suspended creator products/profiles disappear from catalogue, sitemap, share previews and public creator pages.
   - Creator dashboard remains read-only and clearly explains suspension; reinstatement restores creator operations and public visibility.
   Evidence/CI/manual notes: migration 017, admin endpoint/UI, creator read/write guards and public catalogue filters implemented; CI and PostgreSQL-backed permission tests pending.


20. [NOT TESTED] Passwordless customer checkout and order review UI.
   Required checks:
   - Checkout loads only the selected published product/version and shows its exact price/currency.
   - Customer can submit without a password account; no customer role or password is created.
   - Email validation/preflight rejects malformed and known disposable addresses.
   - Product/version availability is rechecked by the server using database-authoritative price.
   - Order review clearly discloses final-sale/no-refund policy, exact-version lifetime access and any processing fee (currently not enabled or guessed).
   - Idempotent retries do not create duplicate orders; mismatched reuse returns conflict.
   - The UI never claims a charge or purchase access before verified payment fulfilment.
   Evidence/CI/manual notes: `backend/src/routes/checkout.js` creates pending orders in a single PostgreSQL transaction using the published product/version price, snapshots the exact product/version and creator/platform shares, creates the pending payment row, and enforces a unique checkout idempotency key (migration 016). `backend/test/checkout.test.js` covers authoritative pricing, 80/20 split, idempotent retry/conflict, unavailable/free products and disabled payment initialization. Live PostgreSQL migration/application and database-backed endpoint verification remain pending.


21. [NOT TESTED] Paystack checkout initiation.
   Required checks:
   - Initialization remains disabled unless PAYMENT_ENABLED, PAYMENT_FEE_POLICY_CONFIRMED, merchant currency allowlist, secret key and HTTPS callback URL are configured.
   - Customer email and pending order/reference are matched server-side; amount/currency come only from the database order.
   - Unsupported/unconfirmed merchant currencies are rejected before provider calls.
   - Paystack authorization URL is validated against the official checkout host before browser redirect.
   - Missing/invalid credentials and provider failures never expose secrets or claim a charge.
   Evidence/CI/manual notes: guarded endpoint and checkout redirect control added; disabled-by-default test added. Sandbox initialization requires owner-provided Paystack test credentials and confirmed merchant currency configuration.


22. [NOT TESTED] Raw-body-safe signed Paystack webhook intake.
   Required checks:
   - Webhook route receives exact raw JSON bytes before any JSON parser.
   - Invalid/missing/expired signatures are rejected using timing-safe comparison.
   - Malformed JSON, oversized bodies and missing event identifiers are rejected safely.
   - Valid events are stored with a unique provider event key; duplicate delivery returns success without duplicate records.
   - Persisted event payload excludes customer email, card authorization details and other unnecessary personal/payment data.
   - Intake never marks an order paid or grants access before the separate verification/fulfilment process.
   Evidence/CI/manual notes: raw middleware, webhook route and unit tests added; latest CI and real Paystack signed-event verification pending.


23. [NOT TESTED] Independent provider transaction verification before fulfilment.
   Required checks:
   - A signed webhook is only an intake signal and never grants access directly.
   - The worker independently calls Paystack's transaction verification endpoint using the stored payment reference.
   - Provider verification errors, timeouts and unsupported event types cannot mark an order paid.
   - Verification retries are bounded and observable.
   Evidence/CI/manual notes: `backend/src/lib/paystackWebhookProcessor.js` independently calls `verifyTransaction` before an event can enter the verified state. Backend CI run 47583327514 passed after the customer/order matching changes; live Paystack sandbox verification and provider outage simulation remain pending.

24. [NOT TESTED] Validate amount, currency, reference, status and customer/order match.
   Required checks:
   - Provider status must match the signed event type.
   - Provider reference, amount and currency must exactly match the signed event and stored payment/order.
   - Provider customer email must match the order email case-insensitively.
   - Provider and signed-event order ID/reference metadata must match the stored order.
   - Any mismatch is recorded as a failed verification and cannot trigger fulfilment.
   Evidence/CI/manual notes: validator and processor now enforce event/provider status, reference, amount, currency, stored payment amount/currency, customer email, order ID and order reference metadata. Automated mismatch tests were added; backend CI run 47583327514 passed. Live provider payload compatibility remains pending.


25. [NOT TESTED] Idempotent payment event handling and replay protection.
   Required checks:
   - Webhook signature is checked against the raw request bytes before storage.
   - Provider event IDs are unique and duplicate deliveries do not create duplicate work.
   - Workers claim rows with row locks and skip-locked concurrency control.
   - Stale processing leases recover after worker crashes; retries are bounded.
   - Replayed success events cannot create duplicate purchases, access tokens or notifications.
   Evidence/CI/manual notes: unique `(provider, provider_event_id)` storage, `ON CONFLICT DO NOTHING`, `FOR UPDATE SKIP LOCKED`, bounded attempts and ten-minute processing leases are implemented. Migration 019 adds lease recovery, including pre-existing stuck rows. Webhook and worker tests cover duplicate intake, concurrent-safe claiming, lease recovery and repeated entitlement inserts. Latest CI run 47583541277 is queued; do not mark tested until it completes.

26. [NOT TESTED] Atomic payment/order/purchase/access fulfilment transaction.
   Required checks:
   - Verified success is required before fulfilment.
   - Payment/order status, exact-version purchase entitlements, hashed access tokens, customer access email outbox, purchase email outbox and webhook fulfilment marker commit together.
   - Any failed insert/update rolls back the whole transaction; repeated fulfilment is harmless.
   - No access is granted for missing/mismatched order items.
   Evidence/CI/manual notes: `fulfilVerifiedPaystackEvents` uses a single PostgreSQL transaction per verified event, locks the event/payment/order, verifies amount/currency and eligible states, inserts one purchase per order item, hashes derived access tokens, enqueues both customer access and purchase emails, and sets the completion marker before COMMIT. Code review confirms rollback on errors. Database-backed rollback/replay tests and live sandbox verification remain pending.

27. [NOT TESTED] Pending, failed, abandoned, delayed and duplicate payment handling.
   Required checks:
   - Pending state persists until verified provider outcome.
   - Verified failed events transition only pending payment/order rows to failed and never downgrade a paid order.
   - Delayed success is reconciled safely and cannot grant access to a cancelled/abandoned order.
   - Abandoned checkout is distinguished from provider failure; late provider success is surfaced for admin reconciliation rather than silently discarded.
   - Duplicate and out-of-order events remain safe.
   Evidence/CI/manual notes: verified `charge.failed` now marks only pending payment/order records failed; successful records are not downgraded. Pending and delayed success are handled through stored webhook events and transactional fulfilment. Explicit abandoned-checkout expiry/reconciliation and out-of-order provider event tests are still pending. Latest CI run 47583541277 is queued.


28. [NOT TESTED] Pending, failed, abandoned, delayed and duplicate payment handling.
   Required checks:
   - Pending provider outcomes remain pending and are not mistaken for paid or failed.
   - Verified failed outcomes only transition pending payment/order records; they cannot downgrade a paid order.
   - Verified abandoned outcomes mark only pending payment/order records abandoned/cancelled.
   - Delayed success is queued as a normal verified webhook event; reconciliation itself never grants paid status or access.
   - Duplicate and mismatched events remain idempotent and cannot create duplicate fulfilment.
   Evidence/CI/manual notes: Added tests for pending, failed, abandoned and delayed-success reconciliation paths. Backend checks passed in CI run 47626975900. Earlier failed-charge mock test was corrected and rerun successfully. Live Paystack sandbox tests, out-of-order delivery simulation and real PostgreSQL concurrency/recovery tests remain pending. Late-success-after-abandonment and exhausted uncertain-initialization exceptions are exposed to finance admins in the exception queue; review notes are audited without changing payment/order/access state.

29. [NOT TESTED] Customer-facing payment status and confirmation pages.
   Required checks:
   - Paystack return page treats provider redirect parameters as untrusted and confirms status only through the backend.
   - Order lookup requires both order reference and matching checkout email; unknown/mismatched details return no order data.
   - Status response is private/no-store and excludes customer personal data.
   - Pending status refreshes automatically; paid, failed and abandoned/cancelled states have distinct, truthful messages.
   - Paid confirmation explains secure access email processing without claiming that email delivery has already completed.
   Evidence/CI/manual notes: Added POST /api/checkout/orders/:orderReference/status, a responsive /payment/status page, email-bound order lookup, no-store response and pending auto-refresh. Checkout order review links to the status page. Backend tests and frontend production build passed in CI run 47626975900. Browser/mobile walkthrough and Paystack sandbox callback test remain pending.


30. [NOT TESTED] Transparent processing-fee disclosure before payment.
   Required checks:
   - Checkout clearly shows subtotal, processing fee and final total before payment initiation.
   - No fee is invented or silently added while the fee policy is unconfirmed.
   - Prepared order breakdown matches server-calculated subtotal, processing fee and total.
   - Any future customer-paid fee policy is shown before the customer is redirected to Paystack.
   Evidence/CI/manual notes: Checkout now states that no processing fee is applied while online payments are disabled and displays the complete prepared-order breakdown from server-returned amounts. Owner fee policy remains ACTION REQUIRED in the master backlog; visual/browser verification is pending.


31. [NOT TESTED] Payment reconciliation and admin exception handling.
   Required checks:
   - Stale pending payments are reconciled against Paystack using the stored reference and exact order/customer/amount/currency metadata.
   - Pending outcomes remain pending; verified failures and abandoned outcomes update only eligible pending records.
   - Delayed success is queued for the normal verified webhook/fulfilment pipeline, never directly marked paid by reconciliation.
   - Fulfilment failures and database connection failures are persisted with a bounded retry counter; retries stop after 24 attempts.
   - Late verified success for failed/abandoned/cancelled orders is visible to finance administrators and cannot grant access automatically.
   - Only super_admin and finance_admin receive payments.reconcile; review notes are appended to event payload and immutable audit logs, and reviewing never changes payment/order/access state.
   Evidence/CI/manual notes: Added fulfilment exception persistence, bounded retries, admin exception queue and audited review-note endpoint; migration 022 grants the permission only to super_admin and finance_admin. API tests verify unauthenticated access is rejected. Processor tests cover late success after abandonment and database connection failure. Backend checks/migration preflight and frontend production build passed in CI run 47627785446. Live PostgreSQL, Paystack sandbox, role-matrix and operational recovery walkthroughs remain pending.


32. [NOT TESTED] Prevent duplicate charges/orders and safely recover partial failures.
   Required checks:
   - Checkout retries reuse one client idempotency key; concurrent duplicate order inserts recover and return the already committed matching order.
   - Reusing an idempotency key for different email/product/version details is rejected.
   - Concurrent payment initialization is serialized by a locked payment row and an initialization claim.
   - If the provider initialization response is uncertain, the same order is not initialized again; the attempted provider reference is reconciled first.
   - Fulfilment is transactional and idempotent; connection/transaction failures are recorded and automatically retried only up to the configured 24-attempt limit.
   - Repeated webhook/fulfilment attempts cannot create duplicate purchases, access tokens or notifications.
   Evidence/CI/manual notes: Frontend now retains the checkout idempotency key across in-page retries. Backend recovers an order after a unique-key race and tests cover that path. An uncertain Paystack initialization is recorded as an attempted provider reference, blocks another initialization and enters stale-payment reconciliation. Fulfilment retry limits and failure persistence are tested. Backend checks/migration preflight and frontend production build passed in CI runs 47628020536 and 47628172125. Real concurrent PostgreSQL transactions, Paystack sandbox timeouts and process-crash recovery remain pending.


33. [NOT TESTED] Automated payment success, failure, replay, mismatch and outage paths.
   Required checks:
   - Verified successful payment atomically updates payment/order, creates exact-version purchase entitlement, hashed access token, customer-access email outbox and company purchase-notification outbox.
   - Any entitlement/token/outbox insert failure rolls back the full transaction and records a retryable exception.
   - Failed and abandoned events never grant access; delayed success must pass the same verification/fulfilment path.
   - Duplicate webhook events, fulfilment retries and idempotency conflicts do not duplicate orders, purchases or access tokens.
   - Provider verification timeout and database connection failure do not mark payment paid.
   - Mismatched amount, currency, reference, email and order metadata cannot fulfil.
   Evidence/CI/manual notes: Added processor tests for atomic success, rollback, provider verification outage, database connection outage, delayed success, abandoned late success, failed charge, mismatched provider fields and bounded retries. Webhook tests cover raw signature validation, duplicate event intake, malformed payloads and no personal data in stored event payload. Checkout tests cover idempotency and uncertain provider initialization. Backend checks/migration preflight and frontend build passed in CI run 47628811824. Production PostgreSQL concurrency, Paystack sandbox event replay and provider outage drills remain pending.


34. [NOT TESTED] Secure customer purchase/access email.
   Required checks:
   - Access email is enqueued only inside verified successful payment fulfilment.
   - Worker sends only for an active purchase with an unrevoked access token whose stored hash matches the derived token.
   - Link uses the configured public HTTPS origin and does not expose token data in logs or database records.
   - Product/version/order details are escaped in HTML and the email states lifetime access only to the exact purchased version.
   - Delivery retries are bounded, recover stale worker leases and preserve failure details.
   Evidence/CI/manual notes: customer_access_email_outbox is enqueued transactionally with purchase fulfilment. Worker now supports injected dependencies for testing and verifies token hash, active entitlement, revoked status and HTTPS URL before sending. Added email content, HTML escaping, exact-version policy, token-integrity, HTTPS enforcement and delivery success tests. Backend checks/migration preflight and frontend build passed in CI run 47629015656. Live Resend delivery, verified sender-domain, public domain and end-to-end inbox testing remain pending.


35. [NOT TESTED] One-time customer access-link exchange and session security.
   Required checks:
   - Access email contains a random high-entropy token in a URL fragment; the token is not sent in normal HTTP request URLs or referrer headers, and raw token is never stored in plaintext in the database.
   - Token hash is stored for lookup and the raw token is encrypted with authenticated encryption only while awaiting email delivery.
   - Email token expires after 30 minutes, is single-use, and cannot be exchanged after consumption, expiry or entitlement revocation.
   - Successful exchange consumes the email token atomically and creates a separate random session whose hash is stored server-side.
   - Session cookie is HttpOnly, scoped to customer-access endpoints and expires after 30 days; SameSite=Lax in development and SameSite=None; Secure in production for cross-origin credentialed access.
   - Sign-out revokes the server-side session; expired/revoked sessions cannot read the library.
   - Concurrent token exchange cannot create multiple valid sessions from the same one-time link.
   Evidence/CI/manual notes: Added migration 023, AES-256-GCM encrypted outbox token storage, SHA-256 token/session hashes, atomic one-time exchange and revocable HttpOnly sessions. GitHub Actions run 47631198200 passed backend checks, migration preflight and API tests after the email-scoped session changes. Dedicated tests cover one-time exchange, replay rejection, HttpOnly cookie, hashed session and email binding. Production-domain cookie behavior, expiry timing and live database concurrency checks remain pending.


36. [NOT TESTED] Customer learning library and exact-version purchase listing.
   Required checks:
   - Library is available only with a valid active customer access session.
   - Only active purchase entitlements are returned; revoked/suspended entitlements are excluded.
   - Product title and version displayed are immutable order-item snapshots, not current catalogue metadata.
   - Product and exact purchased version identifiers are returned for reader navigation.
   - No customer can enumerate another customer's purchases by changing identifiers or query parameters.
   - Empty, expired-session and database-error states are clear and accessible on mobile and desktop.
   Evidence/CI/manual notes: Added protected /api/customer-access/library endpoint and customer-facing /library page displaying immutable order-item title/version snapshots. Migration 024 adds verified-email session scope and backfills existing sessions; one verified email session lists all active purchases for that email, without exposing other email addresses' purchases. GitHub Actions run 47631198200 passed backend checks and API tests, including multi-purchase listing coverage. Live database migration and browser/device checks remain pending.


37. [NOT TESTED] Protected purchased-version tutorial reader.
   Required checks:
   - Only a valid customer access session can request lesson content.
   - The purchase must belong to that session and have an active entitlement.
   - Lesson content is fetched only from the exact product_version_id recorded on the purchase; later versions are never substituted.
   - Lesson order, title, introduction, type, estimated time and content render correctly.
   - Untrusted lesson content is rendered as text, not executed as arbitrary HTML or script.
   - Content responses use private no-store cache directives and do not expose storage keys or public media URLs.
   - A customer cannot read lessons for another purchase by changing the URL identifier.
   - Loading, empty, expired-session and error states remain accessible and responsive.
   Evidence/CI/manual notes: Added session-protected reader and lesson endpoint. Lessons are selected only through the purchase's stored product_version_id and active entitlement; React renders lesson content as text. Backend tests cover no-session denial, cross-purchase denial and no-store responses. Frontend build and browser/manual reading workflow verification remain pending.


38. [NOT TESTED] Protected lesson media delivery and inline streaming.
   Required checks:
   - Media is uploaded to Cloudinary using authenticated delivery type, never public upload delivery.
   - Server-generated signed delivery URLs match Cloudinary's documented signing rules for the final resource path and file extension.
   - Media metadata and storage keys are never exposed in the customer library/lesson JSON response.
   - Image, video and PDF media are accessible only through a valid session, an active purchase, the verified customer email and the exact purchased version.
   - The API streams media inline with no-store/private headers, nosniff, safe filenames and correct content/range headers.
   - Multi-range requests are not forwarded as if they were a single-range response; valid single byte ranges work for video seeking.
   - Expired/revoked sessions and cross-email/cross-purchase media IDs are denied.
   Evidence/CI/manual notes: Added authenticated Cloudinary upload references, server-side signed delivery URL generation, email-scoped and exact-version media authorization, API streaming and single-range forwarding. GitHub Actions run 47631198200 passed backend checks and API tests, including protected media streaming, unauthorized request denial, signed URL construction and multi-range rejection. The URL signature test mirrors the implementation and does not replace a live Cloudinary delivery test. Live Cloudinary credentials, real image/video/PDF playback, range seeking, production cookie/CORS and mobile browser verification remain pending.


39. [NOT TESTED] Customer purchase access recovery and resend workflow.
   Required checks:
   - Customer submits purchase email and order reference without creating a password account.
   - Matching is restricted to paid orders and active purchase entitlements for the same email.
   - Existing and unknown orders receive the same generic response; no purchase existence is disclosed.
   - Recovery lookup identifiers are stored as keyed hashes and repeated requests are limited to three per order/email in a 30-minute window.
   - A valid recovery revokes prior unused links, creates a fresh random 30-minute one-time token and stores only its hash plus authenticated-encrypted outbox copy.
   - Recovery email is sent through the existing retryable outbox even when new checkout is disabled.
   - The customer-facing recovery form is accessible from invalid/expired access states and works on mobile and desktop.
   Evidence/CI/manual notes: Added migration 025, POST /api/customer-access/recover, generic responses, HMAC lookup hashing, three-per-30-minute rate limiting, token rotation/revocation, encrypted outbox update, independent customer-access email worker startup, URL-fragment links and /access/recover UI. GitHub Actions run 47631600865 passed backend checks, migration preflight, API tests and frontend production build. Live email-provider delivery, database-backed rate-limit concurrency, real customer recovery email and mobile browser checks remain pending.


40. [NOT TESTED] Customer purchase history and access-support contact workflow.
   Required checks:
   - A valid email-scoped session lists all purchases for that verified email, including inactive/revoked entitlements as history.
   - History displays immutable purchased title/version snapshots, order reference, purchase date, paid amount and currency.
   - Only active entitlements provide an Open tutorial action; inactive entitlements remain visible with a clear access state.
   - A configured VITE_SUPPORT_EMAIL creates a safe prefilled support email containing only the relevant order reference and product/version details.
   - Missing/invalid support email configuration does not render a broken or untrusted mailto link.
   Evidence/CI/manual notes: Updated the library query and customer UI. Backend tests verify email-scoped history includes active and revoked purchase records and returns order/amount fields. GitHub Actions run 47631756860 passed backend checks, migration preflight, API tests and frontend production build. Real database history, currency/date display, configured support mailbox and mobile email-client behavior remain pending.


41. [NOT TESTED] Creator sale 80/20 double-entry ledger posting.
   Required checks:
   - Only verified paid creator-owned order items create creator-sale ledger transactions.
   - Creator allocation equals 80% of the immutable order-item line total in minor units; platform receives the remainder.
   - Posting debits the currency-matched payment-clearing account and credits creator-pending and platform-commission accounts.
   - Every transaction balances exactly; no zero-value ledger entries are inserted.
   - Accounts are created/reused safely per creator and currency.
   - The idempotency key prevents duplicate postings on fulfilment retries or replayed events.
   - Ledger transaction and entries commit atomically with payment fulfilment and purchase entitlement creation; any failure rolls the whole fulfilment transaction back.
   Evidence/CI/manual notes: Added backend/src/lib/creatorLedger.js and integrated it into verified Paystack fulfilment. Unit tests cover the 80/20 split, balanced entries, idempotent duplicate handling, invalid allocation rejection and minor-unit edge rounding. The fulfilment integration test asserts three ledger entries are created in the same transaction. GitHub Actions run 47631946839 passed backend checks, migration preflight and API tests. Real PostgreSQL trigger behavior, account uniqueness under concurrency and ledger reconciliation remain pending.


42. [NOT TESTED] Company-owned sale revenue ledger posting.
   Required checks:
   - Only verified paid company-owned order items create company-sale ledger transactions.
   - Creator share is exactly zero and 100% of the line total is credited to company-product revenue.
   - Posting debits payment clearing and credits the currency-matched company revenue account.
   - No creator-pending account or creator liability is created for company-owned sales.
   - Posting is idempotent by order item and balanced with no zero-value entries.
   - Mixed creator/company carts post each line to the correct accounts in the same payment fulfilment transaction.
   Evidence/CI/manual notes: Added migration 026 for company_product_revenue account purpose and company sale posting in backend/src/lib/creatorLedger.js. Unit tests cover 100% company allocation and rejection of any creator share. Payment fulfilment integration test covers a mixed cart with creator 80/20 and company 100% revenue. GitHub Actions run 47632175597 passed backend checks, migration preflight and API tests. Real PostgreSQL account constraints, ledger triggers and reconciliation remain pending.


43. [NOT TESTED] Immutable, balanced ledger transaction enforcement.
   Required checks:
   - Ledger transactions reject UPDATE and DELETE; corrections require a new linked transaction.
   - Ledger entries reject UPDATE and DELETE.
   - Deferred database constraints reject transactions with fewer than two entries or unequal debit/credit totals.
   - Entry currency must match both transaction and financial account currency.
   - Verified payment fulfilment posts all relevant creator/company sale ledger entries within the same database transaction as payment, order, purchase and access email outboxes.
   - A ledger insert failure rolls back all payment fulfilment changes; idempotent retries do not duplicate postings.
   Evidence/CI/manual notes: Migration 027 adds ledger_transactions_immutable; migration 004 already enforces immutable entries, deferred balance constraints and currency matching. Static schema tests verify trigger/constraint definitions, while payment fulfilment integration tests verify ledger posting in the fulfilment transaction. Added backend/test/ledgerPostgres.integration.test.js and enabled PostgreSQL 16 as a real service in GitHub Actions. The integration test applies all migrations and verifies exact minor-unit balances separately for KES/USD, deferred rejection of incomplete/unbalanced transactions, transaction/account currency mismatch rejection, immutable entry/transaction updates, and concurrent duplicate idempotency keys. GitHub Actions run 47640334539 passed migration application, backend checks/tests and frontend production build on commit d777d3bbfb1d32a9e55f29baf3b5c1d52af3ac22. Remaining: add real-database failure/rollback verification for the complete payment-fulfilment transaction and exercise delete immutability and production database reconciliation before production sign-off.


44. [NOT TESTED] Creator earnings attribution by order item, creator, product version and currency.
   Required checks:
   - Each creator-pending credit is linked to exactly one creator-owned order item.
   - The earnings record identifies creator, product, exact product version, line total, creator allocation, platform allocation and currency.
   - Earnings are derived from immutable ledger entries and order-item snapshots, not mutable frontend-supplied values.
   - Reports preserve currency separation and do not combine different currencies.
   Evidence/CI/manual notes: Added migration 028 and the creator_sale_earnings_ledger view, joining creator-pending ledger credits to source order items, creator financial accounts, product/version snapshots and transaction currency. GitHub Actions run 47632325651 passed backend checks, migration preflight and schema/API tests. Actual PostgreSQL view results and reconciliation against source orders remain pending.


45. [NOT TESTED] Ledger-derived creator balances separated by currency.
   Required checks:
   - Account balances are calculated from ledger debits/credits using the normal balance for each account type.
   - Creator pending, available, reserved and paid balances are reported separately.
   - Each balance row is scoped to one creator and one ISO currency code.
   - No query adds different currencies together or applies an implicit exchange rate.
   - Balances reconcile to underlying immutable ledger entries, including reversals/adjustments if later authorized.
   Evidence/CI/manual notes: Added migration 029 with financial_account_balances and creator_financial_balances views. Static schema tests verify ledger-derived balance expressions and grouping by creator_id/currency_code. GitHub Actions run 47632392004 passed backend checks, migration preflight and API tests. Real PostgreSQL sample-ledger reconciliation and cross-currency isolation checks remain pending.


46. [NOT TESTED] Pending, available, reserved and paid earnings calculations.
   Required checks:
   - Balance calculations derive from ledger entries and account normal-balance rules.
   - Creator sale credits initially increase pending earnings only.
   - Pending-to-available and available-to-reserved transfers change only the intended currency/account balances and remain balanced.
   - Available funds exclude pending and reserved amounts; paid totals are not counted as withdrawable.
   - Each creator/currency balance reconciles independently.
   Evidence/CI/manual notes: Migrations 028-029 provide creator earnings attribution and ledger-derived creator_financial_balances for pending, available, reserved and paid amounts. GitHub Actions run 47632392004 passed backend checks, migration preflight and schema/API tests. Real PostgreSQL ledger reconciliation and future settlement/hold transfer tests remain pending. The settlement release/hold policy is not yet approved and must not be guessed.


47. [NOT TESTED] Weekly scheduled payout batch preparation and balance reservation.
   Required checks:
   - Previous completed week is calculated using UTC Monday-Sunday boundaries.
   - One idempotent draft batch is created per currency and period.
   - Every creator with a positive available balance is included; no unapproved minimum threshold is applied.
   - Available account rows are locked before balances are re-read and reserved.
   - Each payout reservation debits creator_available and credits creator_reserved in a balanced, immutable, idempotent ledger transaction.
   - Payout rows link to the reservation transaction and batch; a failed ledger write rolls back batch, payout and reservation together.
   - The worker is opt-in and does not initiate provider transfers or bypass admin approval/destination checks.
   Evidence/CI/manual notes: Added migration 030 idempotency indexes and backend/src/lib/weeklyPayouts.js. The worker is registered in server startup and shutdown but remains disabled unless PAYOUT_SCHEDULER_ENABLED=true. Tests cover UTC periods, multi-currency batches, all positive balances, duplicate-period protection and rollback on ledger failure. GitHub Actions run 47632594176 passed backend checks, migration preflight and API tests. Real PostgreSQL locking, scheduler restart/replay and payout-batch reconciliation remain pending.


48. [NOT TESTED] Creator-initiated early withdrawal from available earnings.
   Required checks:
   - Authenticated creator can request any positive amount not exceeding their available balance in the selected currency; no invented minimum threshold is enforced.
   - Pending and reserved balances cannot be withdrawn.
   - Creator identity is derived from the authenticated account, never from request-body creator IDs.
   - Available account is locked and balance re-read before reservation to prevent overspending/concurrent withdrawals.
   - Request is idempotent; replay returns the original payout without reserving funds twice.
   - Balanced ledger transfer debits creator_available and credits creator_reserved; payout row links to the ledger transaction.
   - Request and audit record commit atomically; insufficient funds or ledger failure rolls back.
   - Creator dashboard uses ISO currency precision and explains that destination/provider verification is still required before transfer.
   Evidence/CI/manual notes: Added migration 031, backend/src/lib/creatorPayouts.js, POST /api/creators/payouts/early-withdrawal and the creator dashboard request form. Tests cover successful reservation, insufficient balance, no available account, idempotency, and input validation. Publishing suspension does not block withdrawal of earnings that are already available; pending and reserved funds remain ineligible. Frontend money-check validates USD/KES/JPY minor-unit conversion and invalid precision. GitHub Actions run 47633835225 passed backend checks, migration preflight and API tests on the current implementation; the frontend production build was still running at the time of this note. A prior eligibility-guard regression was caught by CI and corrected to preserve access to already-available earnings even when publishing is suspended. Subsequent full CI run 47635450620 passed backend checks, migration preflight, API/unit tests and the frontend production build. Real PostgreSQL concurrent withdrawal tests, dashboard browser testing and verified payout-destination/provider processing remain pending.


49. [NOT TESTED] Paystack creator payout destination onboarding.
   Required checks:
   - Only authenticated creator accounts can list providers, read, create or deactivate their own payout destination.
   - Setup remains disabled unless the owner enables PAYSTACK_PAYOUTS_ENABLED and configures server-side Paystack credentials.
   - Initial supported scope is Kenya/KES mobile money only; provider options are fetched from Paystack and inactive/unknown provider codes are rejected.
   - Kenyan mobile numbers normalize safely from local or +254 format; malformed and non-Kenyan numbers are rejected.
   - Creator must explicitly confirm ownership of the destination number before recipient registration.
   - Paystack recipient API payload and guarded transfer/verification adapters are unit-tested with mocked responses; no live transfer is initiated by this adapter.
   - Transfer adapter requires PAYSTACK_PAYOUT_TRANSFERS_ENABLED=true; live keys additionally require PAYSTACK_PAYOUT_LIVE_ENABLED=true.
   - Only the Paystack recipient code, masked account number, last four digits and provider metadata are stored; full phone number is not persisted in application tables or returned to the browser.
   - A recipient code already linked to another creator cannot be claimed by a second creator.
   - Replacing or removing a destination is transactional and audited; payout requests remain blocked from transfer until an eligible active destination and admin/provider execution controls exist.
   - Paystack recipient active status is not represented as identity/KYC verification; identity-verification provider and legal requirements remain separate owner decisions.
   Evidence/CI/manual notes: Added migration 032, Paystack Kenya mobile-money provider/recipient adapter, protected creator payout-destination routes and creator dashboard setup UI. Unit tests cover Kenyan number normalization, provider filtering, recipient payload construction and unsupported provider rejection; API smoke tests cover unauthenticated access. Initial CI runs caught four failures in the new number-normalization/URL assertions and a syntax issue; these were corrected. Full CI run 47635680450 passed backend checks, migration preflight, API/unit tests (including environment-gated transfer/verification adapter tests) and frontend production build. Mock-database orchestration tests now cover admin approval gating, ledger reservation, active destination, duplicate processing protection, safe same-reference retry after ambiguous network errors, definitive rejection and live-key approval. Full CI run 47635842075 passed backend checks, migration preflight, API/unit tests and frontend production build. Added signed transfer-event payload retention, a separate transfer webhook worker, Paystack API verification, reserved-to-paid settlement, failed-transfer traceability without automatic release of reserved funds, and reversed-transfer paid-to-available ledger correction. Admin finance roles now have payout queue, approval with required reason/audit entry, explicit send endpoints and a responsive dashboard review panel. Mocked lifecycle tests cover success, failure, reversal, verification mismatch, unknown reference, duplicate success and disabled worker. Backend CI run 47636957510 passed the full backend checks and tests; full CI run 47637060769 passed backend checks, migration preflight, API/unit tests and frontend production build after the admin dashboard integration. Real PostgreSQL ledger/locking tests, Paystack sandbox recipient registration, signed webhook end-to-end tests, admin browser/device testing and owner confirmation of Transfers eligibility remain pending.


50. [NOT TESTED] Paystack creator payout execution, webhook reconciliation, ledger settlement and admin approval.
   Required checks:
   - Only super_admin, platform_admin or finance_admin can read the payout queue, approve a payout or request a transfer.
   - Approval requires a valid payout ID, a reason, an eligible requested/failed state and an immutable audit record.
   - A transfer can be submitted only for an approved payout with a linked ledger reservation, active verified Paystack destination, KES currency and a valid positive minor-unit amount.
   - A durable payout_attempt and unique provider reference are recorded before the provider request; duplicate/processing requests cannot start a second transfer.
   - Ambiguous network failures retain the same pending reference for safe provider retry; definitive provider rejections are traceable and require review/re-approval before a new attempt.
   - Signed transfer.success, transfer.failed and transfer.reversed events are persisted idempotently and processed separately from checkout charge events.
   - Each transfer event is verified against Paystack API response, stored provider reference, amount and currency before any payout or ledger state changes.
   - Confirmed success moves creator_reserved to creator_paid in a balanced immutable ledger transaction and marks payout paid exactly once.
   - Confirmed failure marks payout/attempt failed but does not silently release reserved funds; funds remain traceable for review.
   - A confirmed reversal after successful payment moves creator_paid back to creator_available through a new balanced immutable ledger transaction.
   - Duplicate/replayed events cannot post duplicate ledger movements; unknown references, amount/currency mismatches and out-of-order state changes are rejected and retained for retry/investigation.
   - Transfer processing remains disabled by default; test transfers require explicit server-side enablement and live transfers require separate owner approval.
   Evidence/CI/manual notes: Added backend/src/lib/paystackTransferWebhookProcessor.js, safe transfer webhook payload fields, a dedicated transfer-event worker integrated with the Paystack webhook worker, finance-admin payout queue/approval/send API routes, and mocked lifecycle tests. Automated tests cover success settlement, failure without automatic reserve release, reversal correction, verification mismatch, unknown payout reference, duplicate success and disabled-worker behavior. Full CI run 47637060769 passed backend checks, migration preflight, API/unit tests and frontend production build. Real PostgreSQL trigger/locking/idempotency tests, provider sandbox tests, live signed webhook delivery, admin browser/device tests and owner confirmation of merchant Transfers eligibility remain pending. Do not mark production testing complete until those checks pass.


51. [NOT TESTED] Failed creator payout retry, recovery and traceable attempts.
   Required checks:
   - Every provider submission has a durable payout_attempt with a unique reference and incrementing attempt number.
   - An ambiguous network timeout leaves the attempt pending and retains the same provider reference so a retry cannot create a duplicate transfer.
   - A definitive provider rejection marks the attempt and payout failed, preserves the failure reason, and does not release reserved creator earnings automatically.
   - A failed payout cannot be resubmitted until an administrator reviews and re-approves it.
   - Re-approval creates a new attempt with a new provider reference and incremented attempt number; previous attempts remain available for audit.
   - Concurrent/duplicate processing cannot start a second transfer while an attempt is already processing or successful.
   Evidence/CI/manual notes: Added focused mocked orchestration tests for retrying an ambiguous timeout with the exact same provider reference and for creating a new incremented attempt only after a failed payout has been re-approved. Existing tests also cover duplicate processing protection and definitive rejection while keeping reserved earnings intact. GitHub Actions run 47638796746 passed backend checks/API tests and the frontend production build on commit ad8cc420dbe60c0821c8541252068bd297acccd6. Real PostgreSQL concurrency/locking, Paystack sandbox behavior, live signed webhook delivery and operational recovery through the admin browser remain pending. No real money was sent; payout transfers remain disabled by default.


52. [NOT TESTED] Creator payout history and currency-separated statements.
   Required checks:
   - Only the authenticated creator's own payout records are returned; the creator ID is resolved from the authenticated user and is never accepted from the browser.
   - Payout history is ordered newest first and paginated without dropping older records.
   - Each payout shows its reference, request type, currency, amount, status, request/processing dates and linked ledger reservation reference where present.
   - Every provider attempt is visible with its attempt number, provider reference, status, timestamps and failure reason, without exposing payout destination secrets.
   - Statement totals are grouped by currency and separately report total requested, paid, in-progress, failed/held-for-review and cancelled amounts.
   - Withdrawal submission refreshes the creator's balances and payout history.
   - Empty history and statement states are clear and accessible on mobile and desktop.
   Evidence/CI/manual notes: Added authenticated GET /api/creators/payouts/statement, creator-scoped payout and attempt queries, currency-separated statement totals, validated pagination, creator dashboard history/statement UI and responsive attempt/pagination styling. Unit tests cover creator scoping in query parameters, attempt detail mapping, separate KES/USD totals, pagination and empty history; API smoke test confirms unauthenticated access is rejected. GitHub Actions run 47639612052 passed backend checks, migration preflight/API tests and frontend production build on commit 4cce36d6923fee5ec5312145976ad6b3715d7c9b. Real PostgreSQL ownership/isolation, actual payout-history reconciliation and browser/device accessibility checks remain pending.


53. [NOT TESTED] Admin payout queue permissions, approval and operations audit.
   Required checks:
   - super_admin, platform_admin and finance_admin receive the intended payouts.manage permission; other roles cannot read or operate the payout queue.
   - platform_admin receives payout-management permission without automatically receiving full finance.read access.
   - Queue read, approval and transfer-send endpoints enforce both the allowed administrator role and payouts.manage permission.
   - Approval requires a valid payout, a review reason, an eligible requested/failed state and a durable audit record.
   - Sending requires an approved payout and remains disabled unless the owner explicitly enables the server-side Paystack transfer controls.
   - Admin queue displays current payout status, latest provider reference and failure reason; operations remain traceable through audit events.
   - Browser navigation and queue controls are visible only to users with payouts.manage and remain usable on mobile and desktop.
   Evidence/CI/manual notes: Added migration 033_platform_admin_payout_permission.sql granting platform_admin the narrow payouts.manage permission without finance.read; added requirePermission('payouts.manage') to queue, approval and send routes; aligned dashboard loading, navigation and section visibility to the same permission. Static authorization/migration tests and unauthenticated API smoke test pass. GitHub Actions run 47639982893 passed backend checks, migration preflight/API tests and frontend production build on commit 64e2acc7282e1fbacc44e75512506ddc032e812c. Real database role/permission application, positive/negative role-token tests, admin browser/device checks and Paystack sandbox operations remain pending. Transfers remain disabled by default.

54. [NOT TESTED] Verified-purchase reviews and ratings.
   Required checks:
   - Review creation requires a live, unexpired, unrevoked customer access session and an active entitlement tied to a paid order.
   - The review is linked by purchase_id, product_id and exact product_version_id; client-supplied email/product/version identifiers are never trusted.
   - Rating is constrained to 1–5; title/review text lengths are bounded; one review per purchase is enforced by the database unique constraint.
   - Public rating aggregates and review lists include only published reviews for publicly approved/published products.
   - Customer reviewer identity is not exposed; public attribution is "Verified purchaser".
   - Only the authenticated creator who owns the product can respond to a published review; response and audit record commit atomically.
   - Customer library provides review submission/status UI, product pages display review aggregates and entries, and Creator Studio lists own product reviews and supports public responses.
   Evidence/CI/manual notes: Reused migration 005 product_reviews schema and its unique purchase constraint. Added backend/src/routes/reviews.js with customer-session-scoped review submission/status, public rating aggregates/reviews, creator-scoped review inbox and owner-checked response endpoints. Mounted review endpoints under the customer-access cookie path and public /api/reviews. Added customer library review form, product-page review display and Creator Studio response controls. Tests cover public published-only visibility, verified session/paid active purchase eligibility, rating validation, duplicate purchase review rejection and creator ownership/role boundaries. GitHub Actions run 47641779897 passed backend syntax checks, all PostgreSQL migrations, backend tests and frontend production build on commit e6cd88e9c08bb6c1bbe4b666d624a93a00852de5. Manual browser/device checks, real production database verification and moderation/reporting integration remain outstanding.

55. [NOT TESTED] Product/creator reporting and moderation workflow.
   Required checks:
   - Verified customer sessions are required to report published products, approved creator profiles and individual published reviews.
   - Report target types and reason codes are allow-listed; details are length-bounded and target existence/publication state is checked server-side.
   - Admin report queue is visible only to users with products.moderate; report decisions require a reason and are transactional with moderation_actions and audit_logs.
   - Reports can be assigned for review, resolved or dismissed; hiding a reported review or product is explicit, audited and updates public visibility.
   - Creator suspension from a creator report requires creators.suspend permission and a reason; other reports cannot change creator status.
   - Product/creator pages and review entries expose accessible report forms; admin dashboard provides the report queue and decision controls.
   Evidence/CI/manual notes: Added authenticated customer-session content and review report endpoints, permission-gated admin report queue and atomic moderation decisions, moderation history/audit writes, explicit content hiding and creator suspension actions. Added reusable product/creator/review report forms and responsive admin Trust & Safety queue controls. Tests cover customer session requirements, report type/reason validation, public product and review report submissions, admin permission boundaries and audit/transaction expectations. GitHub Actions run 47642586658 passed backend checks, PostgreSQL migration preflight/API tests and frontend production build on commit 033161735a543efc4251bad0cd52b421d7b4ce30. Real database moderation decisions, production admin role authorization and browser/device testing remain pending.

56. [NOT TESTED] Copyright infringement reporting and takedown process.
   Required checks:
   - Copyright notice submission requires a verified customer access session, claimant name/contact, rights-holder name, exact public target, description of the original work and public URL of the allegedly infringing material.
   - Claimant must affirm good-faith belief and authority/accuracy declarations; server validates all fields and stores the notice in a dedicated durable table.
   - Notice submission never automatically removes content.
   - Admin copyright queue is permission-gated; decisions require a reason and are transactionally recorded in moderation_actions and audit_logs.
   - A takedown decision hides the reported product or content, or suspends the creator only when creators.suspend permission is present; rejection and continued review remain traceable.
   - Public product and creator pages provide the notice form; admin dashboard exposes the queue and decisions.
   Evidence/CI/manual notes: Added migration 034_copyright_notices.sql, verified-session copyright notice intake, claimant/work/location/declaration validation, admin notice queue and reasoned reviewing/takedown/rejection decisions. Takedown is a human decision; a product is unpublished/suspended or a creator suspended only with the required permission. Added public product/creator notice forms and admin controls. Automated migration/API/permission/audit tests pass; GitHub Actions run 47642989518 passed PostgreSQL migrations, backend tests and frontend production build on commit 2c1f2fbcbb9da8d6b085e8db60e580b76ae1a17d. Production legal wording, jurisdictional review, counter-notice process and real browser testing remain owner/legal-review items; do not represent the workflow as jurisdiction-specific legal compliance.

57. [NOT TESTED] Public terms and conditions.
   Required checks:
   - Public legal-document endpoint serves only the latest published document for the requested language, with English fallback; drafts and superseded versions are never public.
   - Admin legal-document list, detail, draft creation, draft editing and publish operations require platform.settings.manage and an authorized admin role.
   - Document type, version, language, title and content are validated; document type/version/language uniqueness is enforced by the database.
   - Published versions are immutable; publishing a new version supersedes the previous published version for the same document type and language in one transaction.
   - Publication and draft changes are written to the immutable admin audit trail.
   - Public legal page handles unavailable/unpublished documents honestly; footer links expose terms and related policy pages.
   Evidence/CI/manual notes: Added backend/src/routes/legal.js public published-document API and permission-gated admin draft/list/detail/edit/publish endpoints, version supersession and audit records. Added LegalDocumentPage.jsx, AdminLegalDocumentsPage.jsx, App routes and footer policy links. Existing legal_documents schema enforces unique document_type/version/language. Automated governance/API static checks passed. GitHub Actions run 47643423386 passed backend syntax checks, migration preflight, API tests and frontend production build on commit c319f4a79a4f03969946bce2958dd56bcb0ea562. Owner/legal counsel must still supply and publish the approved final terms text; production legal review and browser/device checks remain pending.

58. [NOT TESTED] Privacy policy and data-consent workflows.
   Required checks:
   - Public privacy policy is served only from a published legal-document version; drafts remain private and language fallback is explicit.
   - Customer consent changes require an active verified access session; signed-in account changes derive user identity from authentication, never from browser-supplied IDs.
   - Consent categories are allow-listed and each grant/withdrawal is appended as a new immutable privacy_consents event with version, method, timestamp, IP and user agent.
   - Data-subject requests support access, correction, deletion, portability, restriction, objection and other; requester identity is derived from the verified session/account and request is queued for identity verification rather than automatically deleting data.
   - Cookie preferences default to essential-only; analytics, personalization and optional cookies stay off unless affirmatively enabled; visitors can accept, reject or customize and later revisit the privacy controls center.
   - No optional tracking is enabled by default and no optional technology should run before consent.
   Evidence/CI/manual notes: Added backend/src/routes/privacy.js authenticated-account and verified-customer consent endpoints plus data-subject request intake, using existing privacy_consents and data_subject_requests tables. Added CookieConsentManager, PrivacyControlsPage, privacy route and footer links. Automated tests verify session-scoped consent, withdrawal as false consent record, privacy request identity and optional-off defaults. GitHub Actions run 47643821423 passed backend checks, PostgreSQL migrations/API tests and frontend production build on commit e7ef0ed8f5acc1340604a4611bf3140a4cc68970. Real account-token flows, browser consent behavior, legal policy publication, retention/deletion operations and jurisdictional review remain outstanding.

59. [NOT TESTED] Creator agreement and legal disclosures.
   Required checks:
   - Creator onboarding loads only the latest published creator agreement for the requested language, with English fallback.
   - Applicant must affirmatively accept the exact current document ID; server rechecks that the same document remains published inside the onboarding transaction.
   - Acceptance record stores legal document version, user, acceptance context, timestamp, IP and user agent; resubmission after rejection records fresh acceptance.
   - Creator agreement content is accessible on the public legal-document page; drafts and superseded versions are not public.
   - Admin legal publishing is restricted to platform.settings.manage and all draft/publish changes are audited.
   Evidence/CI/manual notes: Existing creator agreement endpoint and onboarding transaction validate the exact current published agreement and insert legal_document_acceptances with creator_registration context, IP and user agent. Added test assertions for exact-version check, acceptance records and affirmative UI checkbox. Shared legal-document management and public policy pages were added. GitHub Actions run 47644167398 passed backend checks, migrations/API tests and frontend production build on commit 18756585e41dced3760925f05afd37186f0750be. Owner/legal counsel must still approve and publish the final creator agreement text; actual creator onboarding browser acceptance remains pending.

60. [NOT TESTED] Clear no-refund policy disclosure before checkout.
   Required checks:
   - Checkout displays the no-refund rule before order creation and links to the public no-refund policy document.
   - Customer must explicitly acknowledge that purchases are final and no refunds are offered; the browser cannot create an order without the acknowledgement.
   - Backend independently rejects order creation unless policyAccepted is true.
   - Order records the accepted policy version and acknowledgement timestamp; when a published refund_policy legal document exists, its exact document version is also recorded in legal_document_acceptances with customer_purchase context.
   - No refund request, approval, processing or refund-ledger feature is introduced.
   Evidence/CI/manual notes: Added migration 035_purchase_policy_acknowledgement.sql and backend checkout validation/recording. Checkout UI now requires a no-refund checkbox and links to /legal/refund_policy. Orders record purchase_policy_version and purchase_policy_acknowledged_at; a published refund_policy document is captured in legal_document_acceptances. Tests cover rejection without acknowledgement, static policy version recording and published document acceptance. GitHub Actions run 47644167398 passed PostgreSQL migrations, backend tests and frontend production build on commit 18756585e41dced3760925f05afd37186f0750be. Owner/legal counsel must still approve and publish the final no-refund legal document; browser/device testing remains pending.

61. [NOT TESTED] Complaint and dispute-response workflow (not a refund workflow).
   Required checks:
   - Customer ticket creation and conversation access require an active verified purchase access session; ticket ownership is derived from the session email.
   - Optional order references are checked against the same verified customer email before linking.
   - Support categories include purchase dispute and billing question but exclude refund; no refund request, approval, processing or refund-ledger path is implemented.
   - Customer messages cannot read internal notes; closed tickets cannot be replied to, while resolved/waiting tickets can be reopened by a customer reply.
   - Support queue, detail, status/priority updates, replies and internal notes require support.manage and authorized support/admin roles.
   - Support status changes, messages and internal notes are audited; customer replies and staff responses remain in one ordered conversation.
   - Customer and admin support interfaces are responsive; notifications use the customer-facing ticket reference.
   Evidence/CI/manual notes: Added migration 036_support_dispute_categories.sql replacing the legacy refund support category with purchase_dispute/billing_question. Added backend/src/routes/support.js customer-session ticket creation/list/detail/replies and support.manage-protected admin queue/detail/status/reply/internal-note endpoints. Added customer SupportPage and AdminSupportPage with mobile-responsive layout. Tests cover verified identity, refund category rejection, purchase dispute creation, ticket ownership, customer replies, internal-note visibility boundaries and support permission/audit contracts. GitHub Actions run 47644860657 passed PostgreSQL migrations, backend tests and frontend production build on commit 5d88a669e2e008198baab20bf1efaf4d784ead13. Real support-agent role-token tests, notification email delivery and customer/admin browser/device testing remain pending.

62. [NOT TESTED] Cookie/privacy controls where legally required.
   Required checks:
   - First-visit privacy banner explains essential versus optional storage and offers accept, reject and customize choices.
   - Essential storage is always on; analytics, personalization and optional cookies default off and remain off unless affirmatively enabled.
   - Choices are stored with a version and timestamp and can be changed later through a persistent privacy-controls page.
   - Privacy controls expose marketing email/SMS and analytics/personalization/optional-cookie preferences; authenticated user or verified customer changes are recorded in privacy_consents as append-only grant/withdrawal events.
   - No optional tracking or analytics script is loaded before consent; no optional tracker is enabled by this implementation.
   - Published cookie/privacy policies are linked from the site footer and preference UI.
   Evidence/CI/manual notes: Added CookieConsentManager with essential-only defaults, accept/reject/customize controls and versioned local preference storage; added PrivacyControlsPage for later preference changes, server consent history and data-subject requests. Added authenticated and verified-customer privacy consent API. Public cookie/privacy policy pages and footer links use the legal document publishing system. Automated tests cover optional-off defaults and consent workflows; GitHub Actions run 47643821423 passed backend tests and frontend production build on commit e7ef0ed8f5acc1340604a4611bf3140a4cc68970. Browser consent persistence, cross-device preference synchronization, jurisdictional cookie policy review and any future analytics vendor integration remain pending.

63. [NOT TESTED] Complete order and payment operations dashboard.
   Required checks:
   - Order list is permission-gated by orders.read, supports status/search filters and bounded pagination.
   - Order detail shows order totals/currency, product/version snapshots, payment references/status/verification/failure, purchase entitlements and webhook processing metadata without exposing raw provider payloads or secrets.
   - The operational dashboard is read-only; immutable financial records cannot be edited through this view.
   - Purchase-policy version and acknowledgement timestamp are visible for checkout compliance review.
   Evidence/CI/manual notes: Added backend/src/routes/orderOperations.js, mounted at /api/admin/order-operations, and AdminOrderOperationsPage with search, status filter, pagination and order/payment/entitlement/webhook detail. API is restricted to authorized orders.read roles and exposes no mutation endpoints. GitHub Actions run 47645184688 passed PostgreSQL migrations, backend checks/tests and frontend production build on commit 21dcc51a490cc6d2430b45d6a781ea5a192be23a. Live production order data, finance-role access and browser/device verification remain pending.

64. [NOT TESTED] Creator payout operations dashboard.
   Required checks:
   - Finance-admin payout queue displays requested, approved, processing, failed and paid creator payouts with currency-separated amounts and latest provider attempt details.
   - Approval requires an authorized finance role, explicit reason and immutable audit event.
   - Sending is a separate explicit action and remains disabled unless the owner enables server-side Paystack transfer controls.
   - Payout status, attempt history, failure reason and ledger reservation are traceable; no reserved balance is silently released on failure.
   Evidence/CI/manual notes: Existing admin payout queue/approval/send APIs and responsive dashboard panel were implemented with finance-admin permission checks, approval reason/audit, explicit send controls and provider attempt status. Full CI run 47637060769 passed backend checks and frontend production build; run 47637060769 and subsequent runs include payout lifecycle tests. Real PostgreSQL concurrency, Paystack sandbox transfer/webhook delivery, production finance-role browser tests and owner confirmation of merchant Transfers eligibility remain pending. No live payout was sent.

65. [NOT TESTED] Customer access-support tools.
   Required checks:
   - Customer support staff with support.manage can search a customer's purchases by email and see only entitlement/session metadata; token hashes and raw tokens are never exposed.
   - Support can inspect active/revoked customer sessions, expiry and last-used timestamps.
   - Secure access recovery requires an active entitlement for a paid order, revokes outstanding unused links, creates a new one-time token and queues encrypted delivery through the existing email outbox.
   - Session revocation requires a reason, revokes active sessions and unused access links transactionally, and records an immutable audit event.
   - All access recovery/revocation actions are permission-gated and use the existing secure access token lifecycle.
   Evidence/CI/manual notes: Added backend/src/routes/customerAccessAdmin.js admin lookup, session inspection, one-time access reissue and session revocation APIs; mounted under /api/admin/customer-access. Added Customer access assistance panel to AdminSupportPage. Actions require support.manage, secure token configuration and audit reason; raw tokens are never returned. Tests assert permission gates, outbox use, audit records and session metadata boundaries. GitHub Actions run 47645463540 passed backend checks, PostgreSQL migrations/API tests and frontend production build on commit eb986f06573c3aca50f5f647aa028e651a15a720. Real support-role token tests, email outbox delivery and browser/device verification remain pending.

66. [NOT TESTED] Customer support tickets and conversation lifecycle.
   Required checks:
   - Customers create and view tickets only through an active verified purchase session; ticket email ownership is derived server-side.
   - Tickets support general, payment, billing, access, purchase dispute, tutorial, creator-account and technical categories; no refund category or refund workflow exists.
   - Customer and support messages remain ordered; internal notes are hidden from customers.
   - Support staff can prioritize, assign, resolve/close, reply and add internal notes with support.manage permission.
   - Customer reply reopens waiting/resolved tickets; closed tickets require a new ticket.
   - Status changes, support replies and internal notes are transactionally audited; reply notifications reference the customer-facing ticket reference.
   Evidence/CI/manual notes: Added migration 036_support_dispute_categories.sql, customer ticket creation/list/detail/reply endpoints, support-admin queue and conversation endpoints, customer SupportPage and AdminSupportPage. The same admin workspace includes customer access assistance. Tests cover verified session ownership, purchase disputes, refund-category rejection, customer replies and admin permission/audit contracts. GitHub Actions run 47645463540 passed PostgreSQL migrations, backend tests and frontend production build on commit eb986f06573c3aca50f5f647aa028e651a15a720. Real support email delivery, live staff role authorization and customer/admin browser/device tests remain pending.

67. [NOT TESTED] Complete immutable admin audit trail for sensitive actions.
   Required checks:
   - PostgreSQL audit_logs records are protected by a database trigger that rejects UPDATE and DELETE.
   - Audit history supports actor, action, entity, description, timestamps and correlation identifiers with investigation indexes.
   - Authorized audit.read administrators can search/filter/paginate audit events; the general viewer does not expose raw before/after payloads containing potential personal data.
   - Sensitive finance, payout, moderation, support, legal publishing and customer access actions write audit events with actor, target, reason/context.
   - Database integration test proves immutability against actual PostgreSQL triggers, not only application code.
   Evidence/CI/manual notes: Existing migration 007 provides append-only audit_logs and prevent_audit_log_mutation trigger. Added GET /api/admin/audit-logs requiring audit.read, paginated filters and AdminAuditLogsPage linked from AdminDashboard. Added PostgreSQL integration test that inserts a system audit event and asserts both UPDATE and DELETE fail at the trigger. GitHub Actions run 47645731522 passed PostgreSQL migrations, backend tests and frontend production build on commit 8cb55a87555b2bc5c3e8ce16a8b9dc48c4470223. Production permission review, end-to-end audit coverage for every sensitive action and browser/device testing remain pending.

68. [NOT TESTED] Customer product/e-book request portal.
   Required checks:
   - Customer request creation, private request list and support/vote actions require active verified customer access; requester email is never returned by public endpoints.
   - Requests include title, detailed description, category, language and explicit public/private choice; customer is automatically subscribed to availability updates.
   - Public discovery exposes only moderated public requests; supporters are unique per verified email/request.
   - Admin moderation requires products.moderate, supports status/priority/publication decisions and requires a reason; creator roles have no portal or admin routes.
   - Marking a request available requires an approved, published product link and notifies supporters through the notification system.
   - Customer and admin portal interfaces are responsive and show clear status/availability.
   Evidence/CI/manual notes: Added migration 037_product_requests.sql, verified-session customer create/mine/support routes, public moderated request discovery, permission-gated admin moderation and supporter notifications on availability. Added ProductRequestsPage and AdminProductRequestsPage. Automated tests cover verified access, private requester identity, public discovery, supporting requests and moderation permission boundaries. GitHub Actions run 47646630256 passed migrations, backend tests and frontend build on commit 0c104bceb944bffb1fcbf501cb5d13800ae9a96e. Real customer-session browser flows, notification email delivery and admin moderation device tests remain pending.

69. [NOT TESTED] Real platform-wide operational analytics.
   Required checks:
   - Analytics endpoint requires analytics.platform.read and reports actual database-backed totals, paid sales, paid orders, active entitlements and approved creators/published products.
   - Revenue, processing fees and top-product sales remain grouped by ISO currency; no fabricated cross-currency conversion or combined monetary total is shown.
   - Daily paid-order trend and new purchasing customers use actual paid-order records over selectable 7/30/90/365-day periods.
   - Top products and payment processing health use real order_items/payments records; empty states are honest.
   - Admin analytics page refreshes from the API and remains responsive.
   Evidence/CI/manual notes: Added GET /api/admin/analytics/platform and AdminAnalyticsPage with live totals, currency-separated paid revenue, daily orders, first-paid-order customer growth, top products and payment health. Query uses orders, order_items, payments and purchases with date bounds; no conversion assumptions. Automated static analytics contract tests were added. GitHub Actions run 47646630256 passed migrations, backend checks/tests and frontend production build on commit 0c104bceb944bffb1fcbf501cb5d13800ae9a96e. Production-data reconciliation, role-token access tests and browser/device checks remain pending.

70. [NOT TESTED] Real creator-scoped sales/performance analytics.
   Required checks:
   - Creator dashboard requires authenticated creator role and resolves creator profile from req.user.id; browser-supplied creator IDs cannot select another creator's data.
   - Sales, payouts, product performance, 30-day daily sales and ledger balances are filtered by the authenticated creator profile.
   - Sales include only successfully paid orders and use immutable order-item creator share snapshots.
   - Metrics remain grouped by ISO currency and are never combined across currencies.
   - Creator dashboard shows product-level performance, daily sales and ledger balances with honest empty states.
   Evidence/CI/manual notes: Existing GET /api/creators/dashboard queries the authenticated creator profile and scopes product sales, payouts, balances, daily trends and item sales to that profile; it uses paid-order snapshots and currency grouping. CreatorDashboard renders gross creator sales, sales by tutorial, 30-day daily sales and earnings by currency. Added creator analytics scope/currency contract tests. GitHub Actions run 47646706660 passed PostgreSQL migrations, backend tests and frontend production build on commit cd814416ec9357eb449ab61ae27914d20b0be916. Real multi-creator database isolation and browser/device verification remain pending.

71. [NOT TESTED] Background-job monitoring, retries and alerting.
   Required checks:
   - Worker run history records start/finish, duration, claimed/succeeded/failed counts, heartbeat and last error for purchase email, customer access email, Paystack webhook/fulfilment and optional weekly payout scheduler.
   - Consecutive failures create deduplicated warning/critical alerts visible to jobs.manage administrators.
   - Email outboxes and payment charge webhook events retain bounded automatic retry/backoff and stale-processing recovery; authorized manual retry resets only allow-listed failed/dead records and requires a reason/audit event.
   - Worker alerts can be acknowledged with a note and an audit event; queue status and recent runs are visible in the admin dashboard.
   - Payout transfer execution is never retried automatically or requeued from the generic worker UI; payout retries continue through finance review/re-approval.
   Evidence/CI/manual notes: Added migration 038_worker_monitoring.sql, shared workerMonitoring helper, cycle instrumentation in purchase-email/customer-access-email/Paystack/weekly payout workers, worker_jobs/run/alert tables, jobs.manage permission, admin queue/retry/alert APIs and AdminJobsPage. Manual retries are restricted to failed/dead email outbox rows and failed Paystack charge events, with transactional audit entries; payout transfers are excluded. GitHub Actions run 47647658240 passed backend checks, PostgreSQL migration/API tests and frontend production build on commit 1d24ae657a3a228a7269bf2cb53b2d4de5f92518. Live email provider failures, process-kill stale recovery, operational alert delivery and production worker monitoring remain pending.

72. [NOT TESTED] User/account/access administration and security review.
   Required checks:
   - User listing/detail requires users.read and supports search/status pagination; account email verification and creator profile status are visible.
   - Account suspension/closure requires users.manage, reason, transaction and audit record; the acting admin cannot suspend/close themselves and the last active super_admin is protected.
   - Only super_admin can grant/revoke the allow-listed operational roles; super_admin/platform_admin/creator roles cannot be assigned through the generic role endpoint.
   - Authentication middleware rejects suspended/closed app accounts on subsequent API requests.
   - Customer purchase access support is separate from app-user role administration and permits only verified paid purchase access reissue/session revocation with audited reason; raw access tokens are never exposed.
   Evidence/CI/manual notes: Added GET /api/admin/users and /:userId, audited account-status change and super-admin-only operational role grant/revoke endpoints, plus AdminUsersPage. Existing authenticate middleware enforces account_status='active'. Added userAdministration tests for permission gates, self-protection, last-super-admin protection, and restricted roles. Customer access lookup, session inspection, secure one-time link reissue and session revocation are provided in customerAccessAdmin.js. GitHub Actions run 47648105378 passed PostgreSQL migrations, backend tests and frontend production build on commit 9606ac10fb47965757ded4770352f824c25d2791. Actual Neon Auth external session revocation, owner-level admin assignment, multi-role account browser tests and production security review remain pending; app API access is blocked by account status even if an external identity-provider session still exists.

73. [NOT TESTED] Admin settings and operational configuration screens.
   Required checks:
   - Settings list and updates require platform.settings.manage and expose only the four allow-listed operational settings.
   - Boolean feature switches and storefront announcement text are validated server-side; each update requires a reason and is written transactionally to the immutable audit log.
   - Creator application shutdown blocks new creator onboarding at the API boundary.
   - Product request shutdown blocks new customer product requests; support shutdown blocks new ticket creation and customer replies while preserving existing support history.
   - Public configuration exposes only explicitly public settings; storefront announcement is safely rendered on homepage and catalogue pages.
   - Read-only runtime capability indicators show email/Paystack/scheduler configuration without returning or editing secrets; live payments and payouts remain server-side gated.
   Evidence/CI/manual notes: Added AdminSettingsPage, permission-gated settings navigation and route, allow-listed transactional/audited settings updates, and read-only runtime capability status. Fixed the duplicate platform_settings table migration by making 039 seed the canonical 007 schema idempotently. Marked the four approved operational defaults public and restricted the public config endpoint to is_public rows. Enforced creator application, product request, and support ticket/reply shutdowns at backend boundaries; added storefront announcement rendering. Fixed audit_logs UUID entity_id handling for setting changes. Added tests for settings permissions, allow-list validation, transaction/audit behavior, public configuration filtering, feature-off enforcement, migration application and UI. GitHub Actions run 47658678150 passed PostgreSQL migrations, backend checks/API tests and frontend production build on commit 44db81df4cf71550cfe95d50aa27c18c27d8a452. Live administrator browser/device verification, production setting behavior and real-world announcement review remain pending.

74. [NOT TESTED] Verified purchase notification to ybhowto@gmail.com.
   Required checks:
   - Exactly one admin notification is queued per successfully verified and fulfilled paid order, addressed to ybhowto@gmail.com.
   - Notification includes customer, order/payment references, verified timestamp, currency-safe total and all order items with company/creator ownership labels.
   - Outbox enqueue occurs in the same transaction as verified payment fulfilment and entitlement/ledger posting; duplicate webhook processing cannot create duplicate notifications.
   - HTML output escapes customer-controlled fields; invalid/empty order payloads are rejected.
   - Delivery worker retries transient provider failures, recovers stale processing jobs and dead-letters exhausted attempts without undoing a valid purchase.
   Evidence/CI/manual notes: Existing purchaseEmail.js builds the branded HTML/text alert to ybhowto@gmail.com. Verified Paystack fulfilment calls enqueuePurchaseEmail inside the same transaction after exact-version entitlements and ledger entries; the outbox enforces unique order idempotency and requires a paid order with successful verified payment. Worker includes bounded retries, stale-processing recovery and dead-letter handling. Existing purchaseEmail and Paystack fulfilment tests cover destination, item/owner detail, HTML escaping, currency precision, idempotent outbox insert and same-transaction fulfilment. GitHub Actions run 47658678150 passed PostgreSQL migrations, backend API tests and frontend build on commit 44db81df4cf71550cfe95d50aa27c18c27d8a452. Actual Resend sender-domain setup, delivery to the owner inbox and production bounce handling remain pending.

75. [NOT TESTED] Customer purchase/access email delivery.
   Required checks:
   - Verified payment fulfilment queues one customer access email per purchase in the same transaction as entitlement creation.
   - Recipient is taken from the purchase record; the email confirms lifetime access to the exact purchased product version and states that later major versions are separate purchases.
   - Access URL carries a one-time token in the URL fragment; customer page exchanges it for a session without exposing the token in the HTTP request URL.
   - Token is encrypted only in the pending outbox, hashed for lookup, integrity-checked before send, expires after 30 minutes and is consumed once; encrypted payload is cleared after successful delivery.
   - Only active entitlements and unrevoked/unconsumed tokens are eligible; public origin must be HTTPS; failed delivery retries safely without losing the paid entitlement.
   Evidence/CI/manual notes: Existing customerAccessEmailOutbox.js creates branded customer access email, claims/retries outbox work, validates active entitlement, decrypts and hash-checks the one-time token, refreshes 30-minute expiry, requires HTTPS FRONTEND_URL, sends through Resend and clears encrypted token on success. Paystack verified fulfilment inserts the customer access outbox row in the same transaction as purchase entitlement and ledger posting. CustomerAccessPage consumes the token from the URL fragment and exchanges it for a session. Automated tests cover exact-version lifetime wording, HTML escaping, secure link generation, token integrity rejection and non-HTTPS rejection; Paystack fulfilment test asserts customer outbox insertion within the transaction. GitHub Actions run 47658678150 passed PostgreSQL migrations, backend tests and frontend build on commit 44db81df4cf71550cfe95d50aa27c18c27d8a452. Real sender-domain configuration, actual customer inbox delivery, expiry/one-time replay in a deployed environment and browser/device testing remain pending.

76. [NOT TESTED] Creator sale and earning notifications.
   Required checks:
   - A verified paid creator-owned order item creates one notification for the owning creator account; company-owned items do not generate creator earnings notices.
   - Notification is committed atomically with the paid purchase, entitlement and creator ledger transaction; stable source key prevents duplicate sale notifications.
   - Creator notification shows the exact product and currency-safe creator share without disclosing customer email or other buyer personal data.
   - Notification is available in-app and delivered to the creator's verified account email through the shared notification email worker.
   - Email HTML escapes notification content, action URLs remain on the HOW TO? origin, and failed deliveries are recorded with bounded retries and worker monitoring.
   Evidence/CI/manual notes: Added migration 040 source_event_key partial unique index and registered notification_email worker. Added enqueueCreatorSaleNotification, which resolves the creator profile to its app user/email, records a both-channel notification with a stable order-item source key, and rejects orphaned creator ownership. Verified Paystack fulfilment queues the creator notification in the same transaction as creator ledger posting and customer/admin purchase notifications. Added generic notification email delivery worker using notification_deliveries, stale-processing recovery, exponential retry windows, safe same-origin HTTPS action URLs and worker monitoring. Added tests for creator-only transactional notification, duplicate idempotency, missing-owner failure, email escaping, link validation, delivery success/failure and schema. GitHub Actions run 47659898946 passed PostgreSQL migrations, backend tests and frontend production build on commit b63f5111f7f7fe436948c73e69fdaf660b871f4f. Real creator inbox delivery, sender-domain verification, mobile notification display and production retry/alert observation remain pending.

77. [NOT TESTED] Payout status notifications.
   Required checks:
   - Early withdrawal requests and scheduled weekly payout reservations notify the owning creator.
   - Finance-admin approval and Paystack transfer processing notify the creator in-app and by email.
   - Verified Paystack success, failure and reversal events notify the creator only after the payout/ledger transition is recorded.
   - Each lifecycle transition has a stable idempotency key; repeated webhook delivery does not duplicate the notification, while a later distinct attempt can produce a new failed/processing notice.
   - Messages show payout reference, amount and ISO currency, avoid customer data, and correctly explain reserved-fund behavior on failure and return-to-available behavior on reversal.
   Evidence/CI/manual notes: Added enqueuePayoutStatusNotification and transactionally integrated it into early withdrawal requests, weekly payout batch creation, finance approval, transfer initiation/provider rejection, and verified Paystack success/failure/reversal reconciliation. Transition source keys include payout ID, lifecycle state and attempt/approval transition identity. Notifications use both in-app and email channels and the shared monitored notification email worker. Added lifecycle status tests plus existing payout/weekly payout/transfer integration tests; GitHub Actions run 47661113261 passed PostgreSQL migrations, backend checks/API tests and frontend production build on commit 92464d6726eb8c39f4c600f5fc6fa771261f0dc8. Actual creator inbox delivery, provider sandbox payout lifecycle and deployed mobile/browser notification review remain pending.



78. [NOT TESTED] Admin security and moderation alerts.
   Required checks:
   - New creator applications and resubmissions alert active super administrators, platform administrators and content moderators.
   - Customer content reports, review reports and copyright notices alert the moderation team; copyright notices explicitly require human review and never trigger automatic removal.
   - User account status changes and operational role grants/revocations alert security administrators.
   - Creator suspension/reinstatement decisions alert the moderation team.
   - Alerts are inserted in the same database transaction as the triggering action, use stable per-recipient idempotency keys and are available in-app plus email.
   - Only active authorized administrators receive alerts; email is sent only to verified admin addresses; action links use the actual admin route; messages do not disclose reporter email or unnecessary personal data.
   Evidence/CI/manual notes: Added enqueueAdminAlert with role-scoped recipients, stable source_event_key per recipient and the shared monitored notification email worker. Integrated transactional alerts for creator applications/resubmissions, content and review reports, copyright notices, creator status decisions, user account status changes and operational role grants/revocations. Copyright notices remain human-reviewed and do not automatically remove content. Admin emails are only addressed to verified admin accounts and all action links point to the existing /admin route. Added helper and route-integration tests. GitHub Actions run 47663206054 passed PostgreSQL migrations, backend checks/API tests and frontend production build on commit 0b4f73eb351e83bacf8ed9bfe9bef1d7205ae57d. Live Resend delivery to real administrator inboxes, role-specific production recipient checks and deployed admin email/browser verification remain pending.


79. [NOT TESTED] In-app notification centre.
   Required checks:
   - Authenticated users can list only their own in-app/both-channel notifications with bounded pagination and an accurate unread count.
   - Users can mark one notification or all their notifications as read; another account's notifications cannot be read or changed.
   - Reading a notification updates read_at without changing the independent email delivery status or suppressing a pending email.
   - Notification content excludes recipient email and is rendered safely; only relative same-origin action paths are opened.
   - Header, account page, creator workspace and admin workspace provide a clear route to the notification centre; unread count is visible in the public header when signed in.
   - The page is responsive, keyboard accessible, has honest loading/error/empty states and supports refresh and pagination.
   Evidence/CI/manual notes: Added authenticated GET /api/notifications, GET /unread-count, PATCH /:notificationId/read and PATCH /read-all routes scoped to req.user.id and in-app/both delivery channels. Read state uses read_at and deliberately leaves notification.status unchanged so email retries continue independently. Added NotificationCenterPage with pagination, unread count, individual/bulk read actions, refresh, internal-only action links and accessible loading/error/empty states. Added notification links to the public header, account page, creator workspace and admin workspace. Added API tests for user scoping, pagination, unread count, read updates and ID validation. GitHub Actions run 47663571360 passed PostgreSQL migrations, backend checks/API tests and frontend production build on commit 175596311f5455a51f135cae2de78a2e7390339f. Production multi-account isolation, live in-app/email notifications, browser accessibility and mobile/tablet device review remain pending.


80. [NOT TESTED] Production email delivery verification and bounce/retry handling.
   Required checks:
   - Configure the production Resend webhook at `/api/email/resend/webhook` with a securely stored `RESEND_WEBHOOK_SECRET`; verify HTTPS reachability and the six delivery event subscriptions.
   - Verify `EMAIL_FROM` sender domain and `RESEND_API_KEY`; test real transactional email delivery to controlled company, creator and customer inboxes.
   - Verify raw-body Svix HMAC-SHA256 signatures, five-minute timestamp replay protection, duplicate event idempotency and unmatched-event reconciliation.
   - Verify delivered, delayed, failed, bounced, complained and suppressed outcomes against real Resend test/live events.
   - Verify temporary API failures (408/429/5xx) retry with bounded backoff and permanent 4xx provider rejection is dead-lettered without repeated automatic sends.
   - Verify permanent bounce/complaint/suppression creates a role-scoped admin alert and is never automatically retried.
   - Verify customer access-token ciphertext remains encrypted until provider delivery confirmation and is then cleared; the access-token hash remains authoritative.
   Evidence/CI/manual notes: Added migration 041 with idempotent email_delivery_events storage and explicit terminal delivery states. Added signed Resend webhook route with raw-body verification, Svix header validation, constant-time HMAC-SHA256 comparison, five-minute replay window and provider event idempotency. Added delivery-state reconciliation for purchase, customer access and notification email outboxes, including handling events that arrive before the provider reference is persisted. Delayed messages are not duplicated while Resend retries; temporary failures are retryable; bounces, complaints and suppressions are terminal and alert active super/platform administrators. Customer access token ciphertext is retained until delivered confirmation. Resend API 408/429/5xx errors retry; permanent 4xx errors dead-letter. Added tests for signature/replay checks, route guards, duplicate delivery, out-of-order event reconciliation, terminal outcomes, retry classification and dead-letter behavior. GitHub Actions run 47664486252 passed PostgreSQL migrations, backend checks/API tests and frontend production build on commit 83a152c74a83e673c9b63d76e1b861786918e60f. LIVE VERIFICATION IS NOT COMPLETE: owner must configure the Resend webhook and server secret, then verify real inbox delivery and test events. The code intentionally returns HTTP 503 when the webhook signing secret is absent.


81. [NOT TESTED] Language selector, saved locale/time-zone preferences and translated interface.
   Required checks:
   - Verify English is the default and English/Kiswahili selection works on the public header, authentication, catalogue, checkout, customer access/library, notification centre, and admin/creator workspace navigation.
   - Verify signed-out selection persists on the same device and signed-in selection persists in `app_users.preferred_language` across a new browser session/device.
   - Verify the selected IANA time zone is saved and purchase/notification/dashboard timestamps display correctly for multiple time zones, including daylight-saving transitions.
   - Complete translations for all creator/admin workspace content, support pages and legal/policy pages; review all Kiswahili copy with a fluent editor before launch.
   - Verify keyboard/screen-reader labels, responsive layouts and language switching on Android/mobile, tablet and desktop.
   - Do not enable Arabic as a UI language until RTL layout and reading-order tests pass. Additional seeded content locales are metadata options, not a claim that their interface is translated.
   Evidence/CI/manual notes: Added migration 042 to seed global content-language metadata and add `app_users.preferred_language` (default `en`) plus `app_users.timezone`. Added authenticated `/api/preferences` GET/PATCH with active-locale validation and IANA time-zone validation. Added an English/Kiswahili selector, local-device preference storage, signed-in account persistence, locale-aware currency/date formatting, and translation dictionaries for the public navigation/home page, sign-in/creator registration/password recovery/email verification, catalogue/product detail, checkout, customer purchase access/library/reviews, notification centre, and workspace navigation. Added an automated translation-key coverage check to the frontend build. GitHub Actions run 47666678420 passed PostgreSQL migrations, backend checks/API tests, accessibility/responsive/currency/translation checks and frontend production build on commit 6905bd0b2d00538f09a0890e1600c297adae2cf7. Recent verified development: fixed language-change persistence so it updates only `preferred_language` and does not overwrite a deliberately saved time zone; locale preference loading now uses `/api/preferences` and guards against stale async responses. Added English/Kiswahili translations and per-screen language controls for admin analytics, audit logs, jobs/worker health, legal-document administration, order/payment operations, customer product-request moderation, user/account administration, support/access assistance and platform settings/provider readiness. Localized displayed timestamps in the affected admin screens, translated status/priority labels without changing API enum values, and updated related contract tests to assert dictionary keys. GitHub Actions run 47672080651 passed frontend production build, PostgreSQL migrations, backend checks and API tests. Further verified UI work: translated the customer support ticket page, privacy consent/data-subject request page, cookie consent banner (including a language selector within the banner), and public legal-document viewer; the legal viewer now requests the selected interface locale by default and formats its publication date using that locale. The corresponding privacy/legal contract tests were updated. GitHub Actions run 47673269856 passed frontend production build, PostgreSQL migrations, backend checks and API tests. Recent timezone implementation: `/api/preferences` now accepts timezone-only updates without requiring a language change; `TimezoneSwitcher` lets users choose an IANA time zone in Privacy controls and persists it locally for signed-out visitors and to `app_users.timezone` for signed-in users. Customer library, notifications and creator payout/attempt timestamps use the saved zone; date-only sales buckets retain UTC grouping. Added tests for timezone-only persistence and the timezone UI contract. GitHub Actions run 47673279585 passed PostgreSQL migrations, backend checks/API tests and frontend production build on commit 7d8b2290186e1aa0b7634176419ed69d874a21ce. Additional verified locale work: creator tutorial authoring labels, validation, upload feedback, lesson messages and free-version controls are translated in English/Kiswahili; the frontend translation checker now requires non-empty string values and verified 926 keys across both UI languages. GitHub Actions run 47674998734 passed backend checks/API tests and frontend production build. The customer product-request portal now uses translated UI, active content-language registry options and translated request lifecycle labels; GitHub Actions run 47675341188 passed both jobs. The customer payment-status page and payment lifecycle labels are translated; GitHub Actions run 47675542375 passed both jobs. Purchase-history amount formatting now consistently uses the selected locale and saved time zone; GitHub Actions run 47675621601 passed both jobs. Checkout now requests approved product copy in the selected locale while retaining the product's original currency, and its final-purchase policy, validation and provider error messages are translated. Support/privacy placeholders and storefront navigation/search accessibility labels are also localized. GitHub Actions runs 47679181464, 47679273963 and 47679291151 passed the frontend build (and the latter two backend checks/API tests). The admin access-denied/unavailable states and overview header now use translated copy; GitHub Actions run 47679399244 passed both backend checks/API tests and frontend production build. The company product editor/catalogue, creator application review, content moderation, finance and payout panels now use English/Kiswahili keys; the accessibility smoke check accepts the translated financial-table accessible name. GitHub Actions run 47680188411 passed both jobs. Customer access/library fallback-message localization is included in GitHub Actions run 47675702566, which passed both backend checks/API tests and the frontend production build on commit d12b18b29ff6baad047c28e5ea75168e8db57c24. Creator dashboard profile, review-response and early-withdrawal feedback now also uses English/Kiswahili translations; GitHub Actions run 47676097968 passed backend checks/API tests and the frontend production build. MANUAL QA REMAINS OPEN: full admin/creator content, support/legal translations, fluent Kiswahili review, cross-device preference persistence and real browser/device accessibility checks remain outstanding. The master checklist item remains INCOMPLETE.


82. [NOT TESTED] Product content-language metadata and localized product content.
   Required checks:
   - Verify the public `/api/catalogue/languages` list returns only active locale records with native and English names.
   - Verify creator onboarding/profile and creator tutorial creation use supported native-language options; verify company product creation/editing uses the same registry.
   - Verify server rejects unsupported/inactive language codes for creator and company product create/update endpoints.
   - Verify catalogue language filters use the product's original content language, not the viewer's interface locale.
   - Implement and test separately reviewed per-product translations for title, short description and description; define ownership, moderation/approval and fallback to original content before displaying a translation publicly.
   - Verify product language and translated display language remain distinct, and no automatic translation or currency conversion is implied.
   Evidence/CI/manual notes: Migration 042 seeds active global content-language metadata. Added `GET /api/catalogue/languages`, shared supported-locale lookup/validation, and server-side validation for creator tutorial creation, company product create/update, and creator onboarding/profile updates. Creator tutorial creation, company product create/edit, creator onboarding and creator profile present native-language select options rather than free-text language codes. The storefront now displays each product's original content language as a localized language name on catalogue cards and product detail pages, while keeping the viewer's interface language and the product's content language distinct. Backend helper tests cover active locale listing and validation. GitHub Actions run 47674055729 passed PostgreSQL migrations, backend checks/API tests and frontend production build on commit 34b7526883b0b791899c15e1c22c45bfae05b38d. Implementation evidence: Migration 044 adds one translation record per product/locale while keeping draft and approved title/short-description/description fields separate. Creator owners and authorized company administrators can submit supported-language translations; owner routes enforce role, ownership and approved creator status, reject inactive/original-language codes, and write submission audit events atomically. Product moderators can approve/reject with required rejection feedback and audited decisions. The public catalogue, product detail and creator product listings request the selected interface locale, expose only approved translation snapshots and fall back to the original product copy; catalogue language filtering still filters the original authored language. Creator and company editors plus the admin moderation queue are implemented. Added backend/test/productTranslations.test.js contract checks for schema, ownership, active locale validation, approval/rejection, audit and fallback. GitHub Actions run 47677681707 passed backend checks/API tests and frontend production build on commit d457614d18bc07f3557a9f847c4cc1e60d3fdc1f. MANUAL QA REMAINS OPEN: verify creator/company submission, moderator approval and rejection, prior-approved-copy retention, storefront fallback, mobile/tablet/desktop layouts and actual locale switching in browser sessions. The roadmap item is COMPLETE — AWAITING TESTING; this tracker test remains NOT TESTED until those manual/end-to-end checks pass.


83. [NOT TESTED] Public exchange-rate lookup, timestamp metadata and conversion disclosure.
   Required checks:
   - Verify GET /api/exchange-rates validates three-letter ISO currency codes and rejects malformed values.
   - Verify USD-to-quote and non-USD cross-rates use the latest stored USD reference rates, never product or checkout prices.
   - Verify responses include source, effectiveAt, fetchedAt, stale state and an explicit indicative-rate disclosure.
   - Verify identity conversions do not query the database and missing reference pairs return 404 without fabricated values.
   - Verify unavailable database/provider data is reported as unavailable and checkout remains in the product's original currency.
   Evidence/CI/manual notes: Added GET /api/exchange-rates with latest active-currency reference-rate selection, USD-pivot cross-rate calculation, source metadata, effective/fetched timestamps, 48-hour stale indicator and explicit checkout-currency disclosure. Added focused HTTP route tests for valid cross-rates, metadata, invalid codes, identity pairs and missing rates. GitHub Actions run 47672221825 passed backend checks/API tests and frontend production build on commit 512838750494d42d56d1a08062f803f21a34cd3f. The storefront lets visitors choose an active display currency and shows an approximate converted price beside the unchanged original product price on catalogue cards and product detail pages. It suppresses conversions when the stored reference rate is stale or unavailable and displays the effective date, retrieval timestamp, source and checkout-currency disclosure. GitHub Actions run 47672871449 passed backend checks/API tests and frontend production build on commit 458fdcf3e6e79d9ca346c9de1711a360b3612b2b; run 47678045786 passed frontend production build for the fetched-at timestamp display, with backend checks passing on the preceding route/test run. Storefront browser/device QA, real provider freshness monitoring and checkout merchant-currency owner confirmation remain outstanding. The roadmap item is COMPLETE — AWAITING TESTING; this tracker test remains NOT TESTED until manual/end-to-end checks pass.


84. [NOT TESTED] Merchant-specific checkout currency allow-list.
   Required checks:
   - Verify checkout initialization remains disabled unless payment, fee policy, server credentials and callback configuration are explicitly enabled.
   - Verify PAYSTACK_SUPPORTED_CURRENCIES is parsed as a strict merchant-approved allow-list and an order currency absent from that list is rejected before any provider request.
   - Verify the static Paystack-supported currency guard still rejects currencies outside the provider adapter's supported set.
   - Verify storefront reference conversions never change the product/order/Paystack charge currency.
   Evidence/CI/manual notes: Existing checkout initialization validates the order currency against PAYSTACK_SUPPORTED_CURRENCIES and returns HTTP 422 before calling Paystack when the merchant has not approved that currency. Added a regression test using an NGN order with a KES-only merchant allow-list and asserting no provider call occurs. GitHub Actions run 47673445022 passed backend checks/API tests and frontend production build on commit cc452d2f95853d37d26a375d9fa79d6e15602631. OWNER VERIFICATION REMAINS REQUIRED: after confirming the merchant account's actual enabled currencies, set PAYSTACK_SUPPORTED_CURRENCIES accordingly; no generic provider currency list is sufficient evidence.


85. [NOT TESTED] IANA time-zone-aware payout periods, operational timestamps and purchase receipts.
   Required checks:
   - Verify preferred IANA time zone is loaded and saved independently of interface language; changing language must not overwrite the saved time zone.
   - Verify weekly payout preparation is idempotent and uses the documented UTC Monday–Sunday period, without initiating a transfer.
   - Verify creator payout request, processing and provider-attempt timestamps display in the creator's saved time zone and selected locale.
   - Verify admin operational/review timestamps display in the administrator's saved time zone and selected locale.
   - Verify customer purchase-history/receipt timestamps display in the customer's saved time zone and selected locale.
   - Verify invalid/missing time-zone preferences fall back safely and test daylight-saving transitions and cross-device preference persistence.
   Evidence/CI/manual notes: LanguageContext loads and saves IANA time-zone preferences separately from language. Weekly batch preparation remains an idempotent UTC Monday–Sunday draft process and does not transfer funds. Creator payout history, provider attempts, admin operation/review timestamps and customer purchase-history receipt timestamps use locale-aware formatting with the saved time zone. The creator payout history explains the UTC batch boundary and local timestamp display. GitHub Actions runs 47678132645 and 47678177369 passed backend checks/API tests and frontend production build for admin and customer receipt formatting; run 47678335327 passed both jobs for the final payout time-zone disclosure. Manual DST, saved-preference persistence, cross-device and real-browser checks remain outstanding; roadmap item is COMPLETE — AWAITING TESTING.


86. [NOT TESTED] End-to-end international storefront, locale switching and translated-content fallback.
   Required checks:
   - Browser-test English/Kiswahili switching on public catalogue, product detail, creator profile, customer product requests, payment status, customer library, creator dashboard and admin workspace.
   - Verify language selection persists after refresh/login and does not overwrite the saved IANA time zone; verify the reverse is also true.
   - Verify translated product title/short description/description appear only after moderator approval and fall back to original text for pending, rejected or unavailable translations.
   - Verify original product language filters remain independent from the viewer's interface/display locale.
   - Verify approximate reference currency never changes product price, order currency or provider charge currency; stale/unavailable rates suppress the estimate and retain disclosure.
   - Verify purchase receipt and payout/admin timestamps format correctly in representative IANA zones, including daylight-saving transitions.
   - Verify keyboard navigation, screen-reader labels, responsive layouts and locale-specific text wrapping at mobile, tablet and desktop widths.
   Evidence/CI/manual notes: Added frontend/scripts/internationalization-check.mjs to the production build. It checks cross-surface language preference, locale-aware storefront queries and conversion disclosure, product request language options, payment status language controls, and saved-time-zone formatting for creator payout, admin and customer purchase-history timestamps. This is an integration contract check, not a substitute for real browser E2E or fluent-language QA. GitHub Actions run 47678736461 passed backend checks/API tests and frontend production build with the internationalization integration gate enabled. The integration gate now also asserts that all 22 routed page files expose the language preference context; GitHub Actions run 47679683482 passed both jobs. Browser/device, DST, accessibility and manual locale tests remain outstanding; keep the roadmap end-to-end item INCOMPLETE until those checks pass.


SECTION K — SECURITY, RELIABILITY AND LAUNCH READINESS

[NOT TESTED] API rate limiting and abuse protection across sensitive endpoints.
Required checks:
- Run node --test backend/test/rateLimit.test.js (or the backend test suite) and confirm allow, limit-exceeded/429, Retry-After, and fail-closed/503 behavior.
- Run the migration preflight and apply migration 045_api_rate_limiting.sql to a disposable/test PostgreSQL database.
- Verify concurrent requests across two API instances share the same PostgreSQL counter and cannot exceed the configured threshold.
- Verify separate auth, checkout, customer-access and global scopes do not share counters.
- Verify spoofed X-Forwarded-For is ignored unless TRUST_PROXY_HOPS is explicitly configured to the actual trusted proxy topology.
- Verify only HMAC digests are persisted and inactive counters older than 24 hours are removed.
- Confirm normal customer, creator and admin browser journeys stay below limits; confirm webhooks and uploads remain functional under expected traffic.
Evidence/CI/manual notes: implementation and focused tests committed on feat/advanced-catalogue-discovery. GitHub Actions run 47682623597 passed on the trusted-proxy fix commit; live multi-instance PostgreSQL concurrency, proxy-topology and operational traffic verification remain pending. Do not mark TESTED yet.


[IN PROGRESS] Secure file upload validation, malware scanning and storage policies.
Required checks:
- Verify JPEG, PNG, WebP, MP4, WebM and PDF allowlists against actual file signatures; reject spoofed MIME types, malformed signatures, empty files and unsupported formats.
- Verify cover images remain limited to 5 MB and lesson media retains the established 10 MB image, 100 MB video and 20 MB PDF limits.
- Verify filenames are decoded and sanitized against path traversal, control characters and excessive length.
- Verify ClamAV INSTREAM integration accepts clean files, rejects malware detections, and fails closed when the scanner is unavailable or times out in production.
- Verify upload ingress throttling runs before body buffering, compressed request bodies are rejected, and parser limits are 5 MB for covers, 10 MB for lesson images, 100 MB for video and 20 MB for PDF.
- Verify every company and creator cover/lesson upload is scanned before Cloudinary storage and no database record or orphaned private asset remains after a failed upload transaction.
- Verify production scanner configuration is private-network-only and ClamAV StreamMaxLength/MaxFileSize permit the maximum supported upload size.
- Verify authorization, draft ownership, audit events, private authenticated lesson storage, normal company/creator journeys, and the separate 40-per-hour authenticated-account upload limits.
Evidence/CI/manual notes: shared validation and ClamAV integration committed on feat/advanced-catalogue-discovery. Focused scanner tests and latest backend/frontend CI are running; live ClamAV/Cloudinary upload tests and owner production scanner setup remain pending. Do not mark TESTED yet.


[IN PROGRESS] Protected media storage and signed/authorized delivery.
Required checks:
- Verify lesson assets are uploaded to Cloudinary as authenticated/private resources and public catalogue covers remain separate.
- Verify the browser never receives a Cloudinary private-media URL or storage key; media is streamed only through the customer-access API.
- Verify each media request requires a valid, unexpired, non-revoked HttpOnly session cookie and an active entitlement for the exact purchased product version and verified email.
- Verify cross-origin and cross-site cookie-bearing media requests are rejected unless they originate from the configured storefront origin.
- Verify one valid byte range is forwarded, multi-range input is not forwarded, valid 206 responses preserve Content-Range, and unsatisfiable ranges return 416.
- Verify redirects from the private media origin are rejected, stream errors/aborted clients are handled safely, and private responses use no-store, inline disposition and nosniff headers.
- Verify malformed cookies fail closed and expired/revoked sessions, other customers, other purchases and unpublished/unowned media cannot retrieve assets.
- Verify real Cloudinary authenticated delivery, video playback/range seeking, PDF/image display, browser cache behavior and cross-origin production deployment.
Evidence/CI/manual notes: protected Cloudinary storage and server-side media streaming already existed; current hardening adds trusted-origin/referer checks, redirect rejection, stream-pipeline error handling, explicit 416 range responses, safe RFC 5987 filenames, and session activity auditing before response headers. Tests now cover valid/hostile origins, malformed cookies, redirect policy, single/multi/unsatisfiable ranges and audit-write failures. GitHub Actions run 47687563378 is queued; live Cloudinary/browser/device checks remain pending. Do not mark TESTED until CI and live verification pass.


[IN PROGRESS] Privacy/data export and deletion request workflows.
Required checks:
- Verify privacy requests are created only for a verified signed-in account or an active verified-email purchase session; never accept an email address supplied by the requester as proof of identity.
- Verify request history and detail are scoped to the authenticated account/email and cannot reveal another customer's references or notes.
- Verify privacy administration routes require both super_admin/platform_admin role and privacy.manage permission; the permission migration must grant access only to those roles.
- Verify administrators can move requests through identity verification and in-progress states, record resolution notes, and close completed/rejected/cancelled requests only once.
- Verify every administrative status change is transactionally audited and terminal requests cannot be reopened through the normal workflow.
- Verify export/portability requests are handled through identity-verified review and securely delivered without exposing public file URLs or credentials.
- Verify deletion requests trigger a documented retention/legal-hold review; financial/order/payment ledger records must not be automatically erased by the request endpoint.
- Verify account and customer-session privacy request history appears in the privacy controls UI, and authorized administrators can use the privacy queue.
Evidence/CI/manual notes: migration 046, verified-account/purchase-session requester endpoints, permission-gated admin queue/status workflow, transactional audit logging, frontend request history and admin review page are implemented. Requester queries now exclude internal resolution notes for both signed-in accounts and purchase-session users; a regression assertion covers the complete requester route module. GitHub Actions backend tests and frontend build are queued; do not mark TESTED until CI and real-account browser review are complete.


[IN PROGRESS] Full request validation and authorization review.
Required checks:
- Run the backend suite and requestValidation.test.js; verify malformed arrays, unknown enum values, invalid UUIDs and out-of-range pagination are rejected before database access.
- Review every public, customer-session, creator, company-admin and platform-admin route for correct authentication, role and permission enforcement.
- Verify all SQL inputs remain parameterized and any dynamic SQL fragments are selected only from fixed allowlists.
- Verify public catalogue/configuration/legal/rate endpoints expose only intended public fields; customer endpoints are scoped to verified email/account ownership; admin endpoints are permission-scoped.
- Verify webhook routes reject invalid signatures before database access and preserve raw-body signature verification.
- Verify malformed JSON, unsupported content types, compressed uploads, oversized payloads and unexpected query/body types return safe 4xx responses.
- Verify no internal notes, raw tokens, provider secrets, private media keys or another customer's data are returned to unauthorized callers.
Evidence/CI/manual notes: reviewed all 23 backend route modules for request input and authorization patterns. Added strict query validation for admin audit, analytics and user listing, order filtering/pagination, notification pagination, and product-request/support queue filters; invalid and array values now return 400 rather than silently broadening a query. Added backend/test/requestValidation.test.js static contracts. Full route-by-route security review, CI and authenticated browser-role testing remain pending; do not mark TESTED.
