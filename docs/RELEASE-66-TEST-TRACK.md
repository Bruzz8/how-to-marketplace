# Release test track — 66-test baseline

This branch is a working track for the currently passing backend test baseline.

## Commands
- `npm test` remains the complete test suite and is intentionally unchanged.
- `npm run test:release` runs syntax checks, migration preflight, and all backend test files except the six explicitly deferred files listed below.

## Deferred failures (6 files)
1. `creatorPayouts.test.js`
2. `creatorPaystackPayouts.test.js`
3. `paystackTransferWebhookProcessor.test.js`
4. `weeklyPayouts.test.js`
5. `creatorAnalytics.test.js`
6. `platformSettings.test.js`

The exclusions are explicit and temporary. They do not delete tests or source code and do not mean the excluded functionality is production-ready. The full `npm test` command and normal CI remain unchanged, so CI will continue to expose these unresolved failures until they are fixed.

## Safety
This branch is not approved for production deployment merely because the scoped command passes. In particular, analytics and platform-settings gaps still need review; only payout-related gaps were previously identified as candidates for later work. Reconcile the six failures before merging to `main`.
