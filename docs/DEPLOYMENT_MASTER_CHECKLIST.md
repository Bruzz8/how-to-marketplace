# HOW TO? — Master Deployment Readiness Checklist

**Reference file:** This is the single working checklist for preparing the current HOW TO? repository for its first controlled public deployment. Update this file as work is completed. Do not mark an item complete until its stated verification evidence exists.

**Repository:** `Bruzz8/how-to-marketplace`  
**Working branch:** `feat/advanced-catalogue-discovery`  
**Current target:** Controlled public beta. Real customer checkout and creator withdrawals are explicitly deferred.

## Status rules

- `[NOT STARTED]` — work has not begun or no reliable evidence is available.
- `[IN PROGRESS]` — work has started but is not verified complete.
- `[COMPLETE]` — implementation/configuration and the required test have passed.
- `[COMPLETE — AWAITING TESTING]` — implementation is in place; required live or acceptance testing remains outstanding.
- `[DEFERRED — OWNER DECISION]` — intentionally excluded from this launch; do not treat as a blocker for the agreed beta scope.
- `[BLOCKED]` — cannot proceed until a stated dependency is resolved.

**Working rule:** After every successful code/configuration change, run the focused test immediately and update this checklist before moving on. Keep implementation completion separate from live testing. Do not mark live scanner deployment or end-to-end malware rejection complete based only on mock tests.

---

## 1. Verified completed work

- [COMPLETE] Cloudinary account configured in GitHub Codespaces with separate `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` secrets.
- [COMPLETE] Cloudinary credentials confirmed available in Codespaces.
- [COMPLETE] Cloudinary Admin API authentication test returned HTTP 200.
- [COMPLETE] Existing backend Cloudinary module loaded successfully.
- [COMPLETE] Real test asset uploaded successfully (640 × 360 SVG) and test asset cleanup succeeded.
- [COMPLETE] Public catalogue, product detail, creator tutorial draft/lesson/submission and admin moderation foundations exist in the audited branch.
- [COMPLETE] Backend test/API-contract and frontend production-build checks have passed on earlier recorded commits. **Re-run against the final release commit is still required below.**
- [COMPLETE] Neon Auth sign-in/session retrieval was previously observed working in development. Production configuration and full profile/role routing remain to be tested.

## 2. Release branch, dependencies and CI

- [IN PROGRESS] Review PR #13 and confirm its final contents are the intended release.
- [IN PROGRESS] Latest CI run #47770434079 (commit `f8b9d024`) is still failing: frontend production build passed; backend migration step passed; backend test step reports 300 passed and 2 cancelled. The cancelled tests are `ClamAV scanner errors and timeouts fail closed` and `ClamAV malware response rejects the upload`; investigate the test-server/socket teardown and rerun the full suite before release.
- [COMPLETE] Backend `npm ci --no-audit --no-fund` succeeds in CI; the current `backend/package-lock.json` includes `jose`. The earlier lockfile-mismatch note was stale and is resolved.
- [IN PROGRESS] Backend syntax checks, migration preflight and API tests run as part of `npm test`; the full command remains failing because of the two cancelled ClamAV tests.
- [COMPLETE — AWAITING TESTING] Frontend production build passed in CI run #47770434079; repeat against the final release commit before deployment.
- [NOT STARTED] Review dependency/security advisories and remove unintended debug/test code.
- [NOT STARTED] Merge the approved release into `main` only after checks and review pass.
- [NOT STARTED] Confirm the Codespace is on the intended release commit and clean/synchronized.

## 3. Creator registration, approval and operating policy — owner decision to implement

**Owner's confirmed decision:** A person may register as a creator using a valid email address and must verify that email. The creator account/application then waits for admin approval. Pending creators may access the workspace, prepare and edit private products, and configure their profile and payout details, but cannot publish to the public catalogue until approved. KYC/identity-card verification is deferred for a later phase. Once approved, the creator can publish directly to the public catalogue without per-product manual approval. Admins retain the ability to unpublish products and suspend creators for policy or safety reasons.

**Commercial split for third-party creator products:** Creator receives **80%**; YB TECH COMPANY/platform receives **20%**. Never reverse this split. Company-owned products are not subject to a third-party creator commission. Actual earnings credits must be based on verified successful payment events, not browser redirects or unverified client requests. The live ledger/payout flow remains dependent on payment-provider integration.

- [COMPLETE — AWAITING TESTING] Enforce verified-email creator registration followed by an admin approval decision before publishing privileges. Pending creators can access the dashboard/workspace in restricted draft mode.
- [COMPLETE — AWAITING TESTING] Ensure pending applicants can access the creator dashboard, private product drafts, uploads and permitted setup APIs, but cannot publish products or withdraw earnings.
- [COMPLETE — AWAITING TESTING] Ensure admin approval unlocks publishing and withdrawals; pending creators retain draft workspace access, while rejection and suspension remain restricted.
- [INCOMPLETE] Keep creator role assignment server-controlled; prevent users from assigning themselves creator/admin/finance roles or escalating privileges.
- [COMPLETE — AWAITING TESTING] Allow pending and approved creators to create, save, edit and manage their own private drafts.
- [INCOMPLETE] Enforce ownership so creators cannot access or modify another creator's products, lessons, uploads or financial records.
- [COMPLETE — AWAITING TESTING] Allow only approved creators to publish products directly to the public catalogue once required product validations pass; do not require manual admin approval for each product.
- [INCOMPLETE] Retain admin powers to unpublish/remove non-compliant products, suspend/reinstate creators and audit those actions.
- [INCOMPLETE] Defer mandatory identity-card/KYC verification while keeping the account and data model ready for a future KYC phase; do not represent creators as identity-verified.
- [INCOMPLETE] Implement and test the **80% creator / 20% platform** split for third-party creator sales; apply no third-party creator commission to company-owned products.
- [INCOMPLETE] Ensure creator dashboards show verified purchases and transparent earnings ledger entries; prevent duplicate credits and distinguish pending, available and withdrawn balances.
- [NOT STARTED] Implement creator notifications for application received, approval/rejection, successful purchases, earnings updates, suspension/reinstatement and payout status.
- [NOT STARTED] Test the full lifecycle: register → verify email → access restricted workspace while pending → create/edit draft → publishing blocked → admin approves → publish → public catalogue visibility.
- [NOT STARTED] Test rejection, suspension, reinstatement, ownership isolation and attempts to bypass admin approval.

## 4. Product creation, media and publication

- [NOT STARTED] Complete and test creator product metadata and lesson editing.
- [NOT STARTED] Complete and test product cover and lesson media upload workflows (images, PDF and video as supported).
- [NOT STARTED] Deploy a private ClamAV scanning service and configure `CLAMAV_HOST`, `CLAMAV_PORT`, and timeout in the production backend.
- [NOT STARTED] Verify scanner connectivity and clean-file result; verify an EICAR test file is rejected in a controlled test (never upload real malware).
- [COMPLETE — AWAITING TESTING] Implement production fail-closed behavior when the scanner is not configured or unavailable; verify in the deployed environment before launch.
- [COMPLETE — AWAITING TESTING] Implement MIME type allowlisting, file-signature validation, size limits and filename sanitization in the upload-security module; CI currently passes the focused validation cases. Authorization and rate-limit verification remain tracked in Section 9.
- [NOT STARTED] Verify private/protected media delivery and ensure draft or paid lesson content is not exposed by public storage URLs.
- [INCOMPLETE] Test approved creator draft → creator publishes directly → public catalogue visibility; separately verify admin can unpublish/remove a product when required.
- [NOT STARTED] Verify product versioning, price/currency validation and exact-version display/access rules.
- [NOT STARTED] Test company-owned product creation, editing, preview, publish/unpublish and archive lifecycle if included in the beta.
- [NOT STARTED] Verify public catalogue search, category browsing, pagination, product detail and empty/error states.

## 5. Authentication, roles and database

- [NOT STARTED] Confirm intended production Neon project/database branch and database owner access.
- [NOT STARTED] Apply and verify all required migrations on the intended production database; migration 013 must be applied before testing its updated draft/moderation lifecycle.
- [NOT STARTED] Confirm migration preflight/checksum validation and ensure migrations are not destructively rerun.
- [NOT STARTED] Verify production `DATABASE_URL` and secure TLS/database connectivity.
- [NOT STARTED] Verify production Neon Auth base URL, issuer and JWKS URL.
- [NOT STARTED] Verify `/api/auth/me` returns the correct profile and role for a signed-in user.
- [NOT STARTED] Test registration, email verification, sign-in, sign-out, session expiry and password recovery in the deployed environment.
- [NOT STARTED] Test missing, invalid and expired bearer tokens; verify protected routes reject unauthorized requests.
- [NOT STARTED] Test creator/admin permission boundaries and all privileged admin role scopes.
- [NOT STARTED] Confirm no secrets, tokens, database credentials or sensitive diagnostics are exposed in browser output or logs.
- [NOT STARTED] Verify database backup schedule and complete a restore test before accepting production data.

## 6. Legal, privacy, contact and customer support

- [NOT STARTED] Draft, owner-review and publish Terms and Conditions.
- [NOT STARTED] Draft, owner-review and publish Privacy Policy.
- [NOT STARTED] Draft, owner-review and publish Creator Agreement consistent with open creator registration.
- [NOT STARTED] Publish copyright/intellectual-property and prohibited-content policies.
- [NOT STARTED] Publish digital-product purchase/access and no-refund wording subject to mandatory consumer rights.
- [NOT STARTED] Review privacy consent, cookies, data retention, account deletion/export and security incident handling.
- [NOT STARTED] Establish appropriate age-related safeguards and parental/guardian consent processes where legally required.
- [NOT STARTED] Configure company-controlled support email/social channels and verify they work.
- [NOT STARTED] Test customer support and privacy request workflows, or clearly disable any unfinished feature in the beta.

## 7. Email and background workers

- [BLOCKED] Resend verified sender setup is waiting for an owner-controlled sending domain; owner has not yet obtained a domain.
- [NOT STARTED] After domain decision, configure Resend API key and verified `EMAIL_FROM` securely.
- [NOT STARTED] Test verification, account, support and other required transactional email delivery and failure handling.
- [NOT STARTED] Verify background workers start, report health, retry safely and shut down cleanly.
- [NOT STARTED] Ensure email-dependent features are disabled or clearly unavailable until a working sender is configured.

## 8. Hosting, production configuration and domain

- [NOT STARTED] Select a hosting provider for the frontend and Node.js backend; confirm persistent worker/runtime support and affordable free/low-cost tier constraints.
- [NOT STARTED] Confirm private network access from backend to ClamAV and secure connectivity to Neon.
- [NOT STARTED] Provision production services only after the hosting/cost review.
- [NOT STARTED] Configure production environment variables and secrets in the hosting provider (never commit secrets).
- [NOT STARTED] Configure backend `NODE_ENV=production`, `PORT`, `FRONTEND_URL`, `DATABASE_URL`, Neon Auth, Cloudinary and scanner settings.
- [NOT STARTED] Configure frontend production API URL, Neon Auth URL and public support/contact settings.
- [NOT STARTED] Configure exact CORS origins and trusted proxy settings for the selected host.
- [NOT STARTED] Deploy backend and verify `/api/health` and `/api/health/database`.
- [NOT STARTED] Deploy frontend and verify it calls the correct production backend.
- [NOT STARTED] Use the host's free subdomain initially if no custom domain is owned; custom domain and DNS can be a later enhancement if HTTPS and required callbacks work on the host subdomain.
- [NOT STARTED] Verify HTTPS/TLS, canonical URL, sitemap/robots, metadata and production crawler behavior.
- [NOT STARTED] Configure logs, uptime/error monitoring, alerts, deployment rollback and operational ownership.

## 9. Security, accessibility, responsive and international readiness

- [NOT STARTED] Verify CORS, security headers, rate limiting, request size limits, input validation and safe error responses in production.
- [NOT STARTED] Verify every protected API enforces authentication, ownership and role/permission checks.
- [NOT STARTED] Review dependencies and known vulnerabilities; document accepted residual risks.
- [NOT STARTED] Verify no private product/media content or personal data is publicly accessible without authorization.
- [NOT STARTED] Test small Android phone, larger phone, tablet and desktop; fix horizontal overflow and broken layouts.
- [NOT STARTED] Test keyboard navigation, visible focus, form labels, accessible error announcements, touch target sizes, contrast and reduced motion.
- [NOT STARTED] Test language switching, locale formatting, timezone-aware dates and currency display; ensure unsupported checkout currencies are not presented as payable currencies.
- [NOT STARTED] Verify empty/loading/success/error states and long content on all critical screens.

## 10. End-to-end beta acceptance tests

- [NOT STARTED] Fresh creator registration → email verification → pending state blocks workspace → admin approval → creator workspace access.
- [NOT STARTED] Approved creator creates product → adds lessons/media → saves/edits draft → publishes directly → product appears in public catalogue; admin takedown control is verified.
- [NOT STARTED] Admin sign-in → review queue → approve/reject with reason → audit log.
- [NOT STARTED] Public visitor browses catalogue → opens product detail → sees accurate publication/version/price information.
- [NOT STARTED] Customer access and protected reader behavior tested for any beta content that is made available.
- [NOT STARTED] Creator cannot access another creator's content or financial records.
- [NOT STARTED] Non-admin cannot access admin or finance APIs.
- [NOT STARTED] Upload safe/rejected/oversized/scanner-unavailable scenarios tested.
- [NOT STARTED] Verify dashboards show real database-backed values and honest empty states.
- [NOT STARTED] Complete smoke test after deployment and record the deployed commit SHA, URLs, test date and results.

## 11. Explicitly deferred by owner — not a blocker for a non-commerce public beta

- [DEFERRED — OWNER DECISION] Paystack customer checkout and live payment activation.
- [DEFERRED — OWNER DECISION] Alternative M-Pesa payment provider investigation and integration.
- [DEFERRED — OWNER DECISION] Paystack Transfers and automated creator payouts.
- [DEFERRED — OWNER DECISION] Automated creator KYC provider selection and integration.
- [DEFERRED — OWNER DECISION] Creator withdrawal requests and live money movement.
- [DEFERRED — OWNER DECISION] Custom domain purchase; use a suitable HTTPS hosting subdomain initially if possible.
- [DEFERRED — OWNER DECISION] Resend account/domain setup until the owner has a sending domain.

**Important launch limitation:** With checkout and payouts deferred, this deployment can be a public beta for browsing, creator registration and product preparation/publication under the configured rules. It is not a fully operational paid marketplace. Do not accept real customer payments or promise creator withdrawals until the corresponding end-to-end payment, entitlement, ledger and payout workflows are implemented, approved and tested.

## 12. Final deployment sign-off

- [NOT STARTED] All beta-scope implementation items above are complete or explicitly deferred with owner approval.
- [NOT STARTED] Final release commit is merged to `main` and its CI checks pass.
- [NOT STARTED] Production database, migrations, authentication and secrets are verified.
- [NOT STARTED] Upload security and scanner checks pass, or unsupported upload functions are safely disabled.
- [NOT STARTED] Legal and privacy launch documents are published and owner-approved.
- [NOT STARTED] Critical creator, admin and public visitor journeys pass in production.
- [NOT STARTED] Security, accessibility, mobile and internationalization smoke tests pass.
- [NOT STARTED] Backups, monitoring, incident contact and rollback are ready.
- [NOT STARTED] Owner gives final approval to announce the public beta.

---

## Change log

- 2026-12-07: Created this consolidated master checklist from the current branch's launch-readiness checklist, feature-status audit, owner-action checklist and the owner's latest decisions.
- 2026-12-07: Recorded Cloudinary as complete based on the successful credential, API authentication, upload and cleanup verification.
- 2026-12-07: Recorded Paystack checkout/transfers and automated KYC as deferred by owner decision; recorded Resend as blocked pending an owner-controlled sending domain.
- 2026-12-07: Corrected Section 2 against CI run #47770434079 and its job logs: backend `npm ci` and ephemeral database migrations passed; frontend production build passed; backend suite had 300 passes and 2 cancelled ClamAV tests. Removed the stale claim that the current lockfile lacks `jose`.
- 2026-12-07: Corrected Section 3 to the owner's clarified creator workflow: verified-email registration → admin approval required before creator workspace access → approved creators publish products directly without per-product approval; KYC is deferred. Corrected third-party creator revenue share to **80% creator / 20% YB TECH COMPANY**. Updated product-publication and end-to-end test expectations. These are policy decisions recorded for implementation, not claims that the code is already complete.
