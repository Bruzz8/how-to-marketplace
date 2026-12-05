# HOW TO? Purchase Email Notifications

## Administrator sale alert

The platform sends one branded purchase notification to `ybhowto@gmail.com` per paid order. The message lists every product in the order and labels each item as company-owned or creator-marketplace content.

The email is queued only after the payment transaction has been verified and the order is marked paid. The outbox has a unique order constraint, retries transient delivery failures, recovers jobs left processing after a worker interruption, and eventually marks exhausted jobs as dead for investigation.

## Email provider configuration

The backend uses Resend's transactional email API. Configure these backend environment variables:

- `RESEND_API_KEY`: secret API key from the Resend account.
- `EMAIL_FROM`: a sender address on a domain verified in Resend, for example `HOW TO? <sales@yourdomain.example>`.

Do not commit the API key. The email worker does not start until both settings are present.

## Payment integration contract — required before live alerts

The repository currently has commerce tables but does not yet contain a Paystack checkout or verified payment webhook handler. Therefore, this notification worker is infrastructure, not a claim that live purchases already trigger email.

When the Paystack handler is implemented, it must:
1. Verify the webhook signature and independently verify the transaction with Paystack.
2. Match the provider reference, expected amount and currency to the pending order.
3. In the same database transaction, mark the payment `successful`, set `verified_at`, mark the order `paid`, and create the purchase entitlements.
4. Before committing that same transaction, call:
   `await enqueuePurchaseEmail(client, orderId)`
   from `backend/src/lib/purchaseEmailOutbox.js`.
5. Commit the payment, entitlements and outbox row together. Do not enqueue from a browser redirect or an unverified webhook payload.

The helper checks that the order is paid and has a successful, verified payment. Duplicate calls for the same order are harmless. If email delivery fails, the worker retries without rolling back the customer's paid order or purchase entitlement.

## Verification

Backend tests cover company and creator product items, recipient address, order/payment references, HTML escaping, currency precision and outbox idempotency. Delivery to a real inbox additionally requires a verified sender domain and configured Resend API key.
