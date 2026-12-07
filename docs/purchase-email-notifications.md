# HOW TO? Purchase Email Notifications

## Administrator sale alert

The platform sends one branded purchase notification to `ybhowto@gmail.com` per paid order. The message lists every product in the order and labels each item as company-owned or creator-marketplace content.

The email is queued only after the payment transaction has been verified and the order is marked paid. The outbox has a unique order constraint, retries transient delivery failures, recovers jobs left processing after a worker interruption, and eventually marks exhausted jobs as dead for investigation.

## Email provider configuration

The backend uses Resend's transactional email API. Configure these backend environment variables:

- `RESEND_API_KEY`: secret API key from the Resend account.
- `EMAIL_FROM`: a sender address on a domain verified in Resend, for example `HOW TO? <sales@yourdomain.example>`.

Do not commit the API key. The email worker does not start until both settings are present.

## Verified payment integration

The Paystack integration is present in `backend/src/lib/paystackWebhookProcessor.js`. It validates the signed webhook, independently verifies the provider transaction, and matches the stored order reference, customer email, amount, currency and metadata before fulfilment.

For a verified successful charge, the worker uses one PostgreSQL transaction to mark the payment successful and verified, mark the order paid, create exact-version purchase entitlements and secure customer-access email outbox rows, post the applicable creator/company ledger entries, and call:

`await enqueuePurchaseEmail(client, payment.order_id)`

The purchase notification outbox row is therefore committed atomically with verified payment fulfilment. Browser redirects and unverified webhook payloads cannot enqueue a sale alert. The unique order constraint makes duplicate enqueue attempts harmless.

The email worker retries transient provider failures with bounded exponential backoff, recovers stale processing rows, and marks exhausted rows dead for investigation. A notification failure does not roll back a valid paid order or customer entitlement.

## Customer purchase-access email

Each fulfilled purchase also queues a separate customer email to the verified purchase email address. The message confirms lifetime access to the exact purchased version and includes a one-time secure link to `/access#token=...`. The customer access page exchanges that token for a secure session and redirects to the library. Tokens are stored hashed for verification and encrypted only while queued for delivery; the outbox clears the encrypted token after successful delivery.

The worker checks that the purchase entitlement is active, the access token remains unconsumed and unrevoked, and the decrypted token matches its stored hash. It requires the configured public HTTPS frontend origin, refreshes the token's 30-minute expiry before sending, and uses the same bounded retry/recovery/dead-letter strategy as the administrative sale alert. Customer links are never sent from an unverified payment event.

## Verification

Backend tests cover company and creator product items, recipient address, order/payment references, HTML escaping, currency precision and outbox idempotency. Delivery to a real inbox additionally requires a verified sender domain and configured Resend API key.
