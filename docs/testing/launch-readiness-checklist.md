# HOW TO? — Launch Readiness and Joint Testing Checklist

Last reviewed: 5 December 2026

This checklist separates what is already present in the repository from what still needs a live test or implementation. A passing syntax check or production build is not proof that an end-to-end business workflow works.

## 1. Current verified baseline

The following items have been reported as completed in the development environment:

- [x] The original twelve database migrations passed preflight and were applied to the development Neon database.
- [ ] Apply migration 013 (`013_product_draft_moderation_state.sql`) to the development database before testing the updated draft/moderation lifecycle.
- [x] Backend syntax checks and API contract suite passed after the latest code changes.
- [x] Frontend production build passed after the latest code changes.
- [x] Neon Auth sign-in and account session retrieval were observed working; the /account to /api/auth/me profile connection still needs confirmation.
- [x] Creator application review endpoints and UI are implemented.
- [x] Creator tutorial draft, lesson authoring, submission and admin moderation workflow are implemented.
- [x] Currency-aware admin financial matrix and permission-scoped analytics are implemented.
- [x] Creator/admin dashboards show data refresh controls and last-updated timestamps.
- [COMPLETE — AWAITING TESTING] Six accessible social icons are always rendered in the public footer; unconfigured channels remain visible but inactive.
- [COMPLETE — AWAITING TESTING] Added database-backed admin management at Admin → Social media settings for Telegram, WhatsApp, Instagram, Facebook, TikTok and YouTube; administrators can add, edit or clear each URL without rebuilding the frontend.
- [COMPLETE — AWAITING TESTING] Social URL updates require HTTPS, platform-specific host validation, a change reason and an immutable audit record; only public URL values are exposed through the public configuration endpoint.
- [COMPLETE — AWAITING TESTING] Migration 054 seeds the four owner-provided channel URLs; TikTok and YouTube remain blank until configured in Admin.
- [INCOMPLETE] Apply migration 054 to the production Neon database, deploy the backend and frontend, then confirm all configured footer links open the intended official destinations.
- [INCOMPLETE] Confirm empty or invalid social URL settings leave icons visible but inactive, and confirm the admin page rejects invalid domains and users without the settings permission.
- [INCOMPLETE] Confirm the social settings page and footer are usable on small mobile screens and with keyboard navigation.
- [x] Re-run the backend test suite and frontend build after the latest code changes.
- [x] Confirm the latest code verification workflow passed.
- [ ] Synchronize `backend/package-lock.json` with `backend/package.json`: a clean `npm ci` currently fails because the lockfile omits `jose`; CI temporarily uses `npm install`.

Latest full code verification: [GitHub Actions run 47447358559](https://github.com/Bruzz8/how-to-marketplace/actions/runs/47447358559) passed on commit d04f8fd. The workflow validated all 13 migration files, passed all eight API contract tests, and completed the frontend production build. This verifies syntax, migration preflight and protected-route contracts; it does not replace live database workflow, browser, payment or mobile testing.

## 2. First priority — account connection and authentication

Do not start feature testing until the account connection is stable.

- [ ] Pull the latest main branch and run the backend and frontend checks.
- [ ] Sign in with the existing verified Neon Auth account.
- [ ] Open /account and capture the connection diagnostics if it fails:
  - HTTP status
  - Requested URL
  - Response URL
  - Response content type
  - Response preview
- [ ] Confirm the request is sent to the intended /api/auth/me endpoint.
- [ ] Confirm the backend returns 200 and the expected user profile.
- [ ] Confirm a missing bearer token returns 401.
- [ ] Confirm an invalid or expired token is rejected.
- [ ] Confirm a verified identity with no application role is sent to creator onboarding.
- [ ] Confirm a creator role opens Creator Studio.
- [ ] Confirm an authorized admin role opens the administration dashboard.
- [ ] Confirm sign-out clears the Neon Auth session and returns to the public homepage.
- [ ] Confirm no access token, database URL or private key appears in browser-visible diagnostics or logs.

## 3. Creator application workflow

- [ ] Submit an application using a new verified account.
- [ ] Confirm the profile is created with pending status.
- [ ] Confirm the creator role is assigned only by the backend onboarding transaction.
- [ ] Submit a second application from the same account and confirm it is rejected as a duplicate.
- [ ] Test invalid country codes and field-length boundaries.
- [ ] Confirm a pending creator can view the status of their application.
- [ ] Confirm a pending creator cannot create a tutorial.
- [ ] Confirm a non-creator account cannot access creator-only endpoints.

## 4. Administrator access and creator review

- [ ] Sign in with a separately provisioned administrator account.
- [ ] Confirm a normal creator cannot access /api/admin/*.
- [ ] Confirm an administrator without creators.review cannot review applications.
- [ ] Confirm a content moderator sees content metrics and review tools but not finance or customer payment details.
- [ ] Confirm an analytics viewer sees permitted aggregate metrics but not order/customer detail records or finance data.
- [ ] Confirm customer-support staff see support/order tools but not creator moderation or finance data.
- [ ] Load the application queue and verify the records match the database.
- [ ] Approve a pending application and confirm the status, reviewer and review timestamp.
- [ ] Reject a different pending application with a valid reason.
- [ ] Attempt rejection without a reason and confirm validation prevents it.
- [ ] Attempt to review an already-reviewed application and confirm a conflict response.
- [ ] Confirm every successful decision creates an audit event.
- [ ] Confirm failed or unauthorized decisions do not change the application.

## 5. Creator tutorial workspace

Use an approved creator account for the positive tests.

- [ ] Load active categories.
- [ ] Create a tutorial draft with a valid category.
- [ ] Confirm the product starts as an unpublished draft and does not enter the moderation queue before submission.
- [ ] Confirm its initial version is 1.0.0 and remains a draft.
- [ ] Add a text lesson and verify the saved content.
- [ ] Edit the lesson and verify the updated content.
- [ ] Confirm the tutorial list shows the correct lesson count and version.
- [ ] Confirm an empty tutorial or empty lesson cannot be submitted for moderation.
- [ ] Submit a tutorial containing real lesson content and confirm its version enters the submitted state.
- [ ] Confirm submitted content becomes read-only to the creator while under review.
- [ ] Confirm rejection returns the version to editable draft state and displays reviewer feedback.
- [ ] Resubmit corrected content and confirm it re-enters the moderation queue.
- [ ] Confirm approval records the reviewer and audit event but does not publish the tutorial automatically.
- [ ] Try invalid titles, descriptions, category IDs and lesson lengths.
- [ ] Confirm a creator cannot read or edit another creator's tutorial or lesson.
- [ ] Confirm a creator cannot edit a published product through draft endpoints.
- [ ] Confirm draft content is not visible in a public catalogue.

## 6. Creator dashboard and financial data

- [ ] Verify product counts against database queries.
- [ ] Verify paid item sales exclude unpaid orders.
- [ ] Verify currency totals are kept separate.
- [ ] Reconcile creator balances against ledger entries.
- [ ] Reconcile payout counts and amounts against payout records.
- [ ] Confirm an empty account shows honest empty states rather than sample metrics.
- [ ] Confirm creator dashboard manual refresh updates the timestamp and database-backed figures.
- [ ] Confirm a creator cannot access another creator's financial records.

### Administrator financial matrix

- [ ] Sign in as a super administrator or finance administrator with `finance.read`.
- [ ] Confirm users without `finance.read` cannot retrieve the financial analytics payload.
- [ ] Confirm sales subtotal, processing fees and customer-paid total reconcile for each currency.
- [ ] Confirm creator and platform shares match paid order-item snapshots.
- [ ] Confirm partially and fully refunded orders remain in gross sales, with successful refunds shown separately.
- [ ] Confirm successful refunds only are included in refunded totals.
- [ ] Reconcile ledger balances against posted ledger entries using the account's normal debit/credit balance.
- [ ] Confirm payout amounts are grouped by status and currency, and failed payouts remain visible.
- [ ] Confirm the 30-day paid-order chart includes zero-order days.
- [ ] Confirm no dashboard calculation adds unlike currencies or assumes an exchange rate.
- [ ] Test large monetary amounts and currencies with zero, two and three minor-unit decimal places.
- [ ] Confirm finance data is not shown to roles without the explicit finance permission.
- [ ] Confirm administrator dashboard manual refresh updates the timestamp and financial figures.

## 7. Responsive design and accessibility

Test on a small Android phone, a larger phone, tablet and desktop.

- [ ] No horizontal page overflow at narrow widths.
- [ ] Navigation opens, closes and remains keyboard accessible.
- [ ] Every form field has a visible, associated label.
- [ ] Sign-in, sign-up and password-reset visibility toggles work and announce their state accessibly.
- [ ] Validation and API errors are announced to assistive technology.
- [ ] Keyboard focus is visible and logical.
- [ ] Buttons have clear accessible names and touch-friendly dimensions.
- [ ] Color contrast is sufficient in both normal and status states.
- [ ] Reduced-motion preference is respected.
- [ ] Long creator names, biographies and tutorial titles do not break layouts.
- [ ] Loading, empty, success and error states are visually consistent.

## 8. Public contact channels and customer support

- [ ] Configure only company-controlled Telegram, Instagram and Facebook profile URLs.
- [ ] Confirm each footer link opens the intended official profile over HTTPS.
- [ ] Confirm empty or invalid social URL settings do not render broken or misleading links.
- [ ] Configure and test the monitored support email address.
- [ ] Confirm social links are usable on small mobile screens and with keyboard navigation.
- [ ] Make clear that social links open external platforms and do not create an in-platform support ticket.
- [ ] Never request passwords, one-time codes, CVVs or full card numbers through social messages.
- [ ] Verify any purchase/payment claim against the platform order and payment records before acting.

## 9. Security and resilience

- [ ] Verify every protected API rejects requests without a valid bearer token.
- [ ] Verify role and permission checks on every admin and creator operation.
- [ ] Verify UUID and input validation on path and body parameters.
- [ ] Verify malformed JSON receives a client error, not an internal server error.
- [ ] Verify oversized request bodies are rejected safely.
- [ ] Verify CORS only permits configured frontend origins.
- [ ] Verify production uses HTTPS and secure environment variables.
- [ ] Verify database errors do not expose SQL, stack traces or secrets to clients.
- [ ] Verify authentication/JWKS outages are distinguishable from invalid credentials.
- [ ] Review dependency vulnerabilities and production logging.
- [ ] Confirm migrations are not rerun destructively and checksum mismatches stop deployment.

## 10. Important launch blockers — features not yet implemented in the current application

The database architecture describes these capabilities, but the current repository does not yet contain the complete application workflows. They must not be treated as launch-ready merely because tables or design documents exist.

- [ ] Public tutorial catalogue, category browsing, search, filtering and product detail pages.
- [ ] Company-owned product management and full creator product submission/moderation/publication lifecycle.
- [ ] Product version creation and version-specific pricing.
- [ ] Customer checkout without mandatory customer login.
- [ ] Paystack payment initialization, signed webhook verification, idempotent event processing and reconciliation.
- [ ] Secure purchase confirmation emails and recoverable, revocable customer access links.
- [ ] Protected online reader with exact-version entitlement enforcement.
- [ ] Refunds, chargebacks and purchase-access adjustment workflows.
- [ ] Financial ledger posting, commission calculation, weekly payout processing and eligible early withdrawals.
- [ ] Creator payout destination verification and failed-transfer recovery.
- [ ] Transactional email, notification delivery and background job monitoring.
- [ ] Customer support workflows and privacy/data-subject request operations.
- [ ] Product reviews and ratings with purchase verification.
- [ ] Complete real-data analytics for platform and creators.
- [ ] Production media storage, upload validation/scanning and protected media delivery.
- [ ] Public legal pages, privacy disclosures, terms, cookie choices and creator agreements.
- [ ] Production monitoring, encrypted backups, restoration drills and deployment rollback.

## 11. Deployment gate

Production deployment is blocked until:

- [ ] Account connection and role routing pass in the deployed environment.
- [ ] Automated backend tests and frontend production build pass.
- [ ] Database health and migration state are verified against the intended production branch.
- [ ] Secrets and allowed frontend origins are configured for production.
- [ ] Payment, webhook, email and protected-access workflows are implemented and tested in provider test mode.
- [ ] Financial calculations and ledger reconciliation pass independent test cases.
- [ ] Critical security, accessibility and mobile usability checks pass.
- [ ] Backups and a restore procedure are demonstrated.
- [ ] Monitoring, alerting and rollback procedures are available.

**Release rule:** a feature is complete only when its backend, database, frontend, authorization, failure handling and end-to-end tests work together. Do not enable real payments or promise customer access until the relevant workflow has passed in a controlled test environment.
