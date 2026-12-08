# HOW TO? Customer Marketplace Restoration

Last updated: 2026-12-08

This document records the customer marketplace work added after the first live deployment. A code change is not considered production-verified until the relevant live flow is tested.

## Implemented — awaiting live testing

- [COMPLETE — AWAITING TESTING] Homepage "Access products" call to action routes to the same /catalogue page as the "Discover" navigation item.
- [COMPLETE — AWAITING TESTING] Responsive catalogue product grid with cover image (or branded placeholder), title, short description, publisher attribution, price and green Buy link.
- [COMPLETE — AWAITING TESTING] Search input filters while typing with a short debounce. Backend search includes product title, descriptions, creator publisher name and category name.
- [COMPLETE — AWAITING TESTING] Existing catalogue filters remain available: category, language, publisher type, free/paid, currency and sorting.
- [COMPLETE — AWAITING TESTING] Company product attribution displays "YB TECH COMPANY".
- [COMPLETE — AWAITING TESTING] Creator product attribution comes from the creator's saved creator_profiles.public_name; it is not re-entered for each product.
- [COMPLETE — AWAITING TESTING] Creator registration now asks for a "Work / business name". Creator onboarding retains the same profile field and explains that it appears on all products.
- [COMPLETE — AWAITING TESTING] Creator products can be prepared and saved as private drafts only; paid pricing, submission for publication and creator sales are blocked until creator monetization and payouts are enabled.
- [COMPLETE — AWAITING TESTING] Account-free product request widget is available on the catalogue and product detail pages.
- [COMPLETE — AWAITING TESTING] Product requests are stored in the existing support_tickets and support_messages tables. Public requests require name, email, subject and details; a database-backed per-email throttle and honeypot are included.
- [COMPLETE — AWAITING TESTING] New requests create in-app notification records for active users with the support.manage permission.
- [COMPLETE — AWAITING TESTING] Administrator-only product request inbox is added to the admin dashboard. It supports search, viewing conversations, request status changes and private internal notes.
- [COMPLETE — AWAITING TESTING] Creator accounts cannot access the administrative request inbox; API access requires an admin/support role and support.manage permission.
- [COMPLETE — AWAITING TESTING] Responsive styling added for mobile, tablet and desktop catalogue cards, request widget and admin inbox.

## Explicitly incomplete / external dependencies

- [INCOMPLETE] **Company Paystack checkout activation.** Paystack Starter is the selected company payment account. The current checkout route only creates a pending order/reference; it does not initialize a Paystack transaction, redirect the customer or process a verified webhook. Complete the company-only Paystack initialize/verify/webhook flow and test it before accepting live payments.
- [COMPLETE — AWAITING TESTING] **Creator monetization lock.** Creators can register and prepare private drafts, but the API rejects creator pricing and publication attempts. Creator-owned products are excluded from checkout. Creator monetization and payouts remain disabled until a supported payout arrangement is ready.
- [INCOMPLETE] **Admin email or Telegram alerts.** Requests are saved in the admin inbox and create in-app notification records. Email/Telegram delivery is not enabled; Resend/API credentials and a verified admin recipient or a separate messaging integration are still required.
- [INCOMPLETE] **Customer-facing replies.** Admin notes are intentionally private and are not sent to customers. A real two-way support conversation requires an outbound email or messaging provider and customer reply handling.
- [INCOMPLETE] **Live customer purchase retrieval and entitlement flow.** Existing customer library screen still indicates that this workflow is being prepared; test and complete it alongside payment activation.
- [INCOMPLETE] **Visual device testing.** Production build passes, but the catalogue and request widget still need hands-on checks on Android phone, tablet and desktop widths.

## Routes and data

- Public catalogue: GET /api/catalogue/
- Product detail: GET /api/catalogue/:slug
- Public product request: POST /api/support/requests
- Admin request list: GET /api/support/admin/tickets
- Admin request detail: GET /api/support/admin/tickets/:ticketId
- Admin private note: POST /api/support/admin/tickets/:ticketId/replies
- Admin status: PATCH /api/support/admin/tickets/:ticketId

The existing support schema from migration 006_notifications_and_support.sql is reused; this restoration adds no new database migration.

## Verification evidence

- Frontend production build: **PASSED** in GitHub Actions quality run 1704.
- Cloudflare Workers backend validation: **PASSED** in GitHub Actions run 26 (syntax checks, selected API tests and Wrangler dry-run).
- Full backend quality suite: **FAILED on existing missing repository artifacts**, including database/migrations/039_platform_settings.sql and backend/src/lib/weeklyPayouts. The suite reported 49 passing tests and 6 failing tests. These unrelated missing artifacts were not bypassed or deleted.
- Production end-to-end tests for catalogue search, creator publisher attribution, customer request submission, admin-only visibility and product pricing: **AWAITING TESTING**.

## Deployment note

Changes are committed directly to the connected GitHub main branch. Cloudflare Pages and the Cloudflare Worker should deploy from their GitHub integrations. Verify the latest production deployment before treating the changes as live.