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
