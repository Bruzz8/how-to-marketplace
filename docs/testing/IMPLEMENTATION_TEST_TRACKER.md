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
   Evidence/CI/manual notes: pending.

