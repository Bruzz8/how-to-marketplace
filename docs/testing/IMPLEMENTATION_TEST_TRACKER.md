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
1. [NOT TESTED] Admin user directory, session visibility and account lifecycle controls.
   Required checks:
   - Super administrator can view Neon Auth users, app users, customers, creators and administrator accounts in one directory.
   - Search by name/email and filter active, suspended, closed/deleted and Neon-Auth-only identities.
   - Valid session count, last activity and five-minute recently-active indicator match Neon Auth session records.
   - Users without an application profile remain visible but cannot be managed until provisioned.
   - Authorized admins can suspend an eligible non-admin account with a required reason; active sessions are revoked and all later API requests are blocked.
   - Suspension notification email contains the actual reason and appeal instructions; delivery is confirmed by the configured transactional email provider.
   - Authorized admins can restore a suspended account; the user can sign in again and the action is audited.
   - Permanent deletion removes the Neon Auth identity and sessions, revokes roles, anonymizes retained app/creator records and preserves commerce/audit integrity.
   - The acting admin and all administrator-role accounts cannot be suspended or permanently deleted through this interface.
   - Unauthorized users cannot read the directory or invoke suspend, restore or delete endpoints.
   - Test table usability at mobile widths and confirm all actions show clear confirmation/result feedback.
   Evidence/CI/manual notes: PR #48 merged as b9100d767097d66febad90b9043c60ea365d6416. Backend/API quality checks passed on implementation commit f5011d6a76e968a1990ca7199b84bacbc246da1e (GitHub Actions run 48723446517); Cloudflare Worker validation passed on the same implementation commit (run 48723438774). Main-branch Worker validation run 48723561229 is pending. Live Neon Auth schema/session query, real email delivery, account lifecycle and mobile UI checks remain pending. No database migration was added.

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


4. [IN PROGRESS] Paystack company-product checkout and settlement.
   Required checks:
   - Checkout creates orders only for published YB TECH COMPANY-owned products; creator products are rejected server-side.
   - Server initializes Paystack using the stored order amount, currency, customer email and immutable payment reference.
   - Reusing the same idempotency key and purchase details reuses the same pending order/reference; reusing it for different details is rejected.
   - Paystack callback verification and signed webhook processing independently verify transaction status, amount, currency and reference before settlement.
   - Duplicate webhook deliveries cannot create duplicate purchases or email jobs.
   - Successful settlement marks the payment/order successful/paid and creates one active purchase record for the exact product version.
   - Failed or mismatched transactions never grant purchase access.
   - The storefront redirects buyers to the validated Paystack-hosted checkout URL and provides a payment-return verification screen.
   - Creator publishing/sales remain disabled; creator drafts and existing creator products cannot use the company checkout.
   - Cloudflare Worker runtime receives PAYSTACK_SECRET_KEY and PAYMENTS_ENABLED; the latter remains false until deployment and external test setup are explicitly approved.
   Evidence: GitHub Actions Cloudflare Worker validation run 48288638474 passed frontend build, backend syntax checks, backend unit tests and Worker dry-run build. PR quality run 48288649338 confirmed the frontend production build passed and the new checkout/webhook tests passed. The overall backend PR suite remains [FAILED] due unrelated existing missing modules/files: frontend/src/lib/i18n.js, backend/src/lib/creatorPayouts.js, backend/src/lib/creatorPaystackPayouts.js, backend/src/lib/paystackTransferWebhookProcessor.js, backend/src/lib/weeklyPayouts.js and database/migrations/039_platform_settings.sql. Payment end-to-end test against Paystack test mode, deployed webhook delivery, customer purchase retrieval/content authorization, buyer receipt email and Resend configuration remain pending.
