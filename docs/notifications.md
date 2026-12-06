# HOW TO? Creator and payout notifications

## Channels

Creator-facing notifications are recorded in the `notifications` table with both an in-app recipient (`recipient_user_id`) and the account email captured at the event. Email delivery attempts are tracked independently in `notification_deliveries`. A notification can therefore remain available in the app when email delivery is pending or fails.

The shared notification email worker uses the configured Resend sender, requires the public HTTPS `FRONTEND_URL`, restricts action links to that same origin, escapes all HTML content, and records provider references and individual attempts. Stale processing attempts are recovered; failed attempts use bounded exponential retry windows. The delivery worker is registered in worker monitoring as `notification_email`.

## Creator sale notifications

For every creator-owned order item, verified Paystack fulfilment records one `creator_sale` notification in the same database transaction as the purchase entitlement and creator ledger posting. It includes the product title and the creator's share in the order currency, and never includes the buyer's email. Company-owned items do not create creator sale notices.

A stable `source_event_key` based on the order-item ID prevents duplicate notifications when payment fulfilment is retried.

## Payout lifecycle notifications

Creator notifications are recorded transactionally for these payout lifecycle events:

- `requested`: early withdrawal request or scheduled weekly payout reservation.
- `approved`: finance administrator approval.
- `processing`: Paystack transfer submission.
- `paid`: provider-confirmed successful transfer and ledger settlement.
- `failed`: provider rejection or confirmed transfer failure; reserved funds remain traceable pending review.
- `reversed`: provider reversal after a completed payout; funds are returned to available creator earnings.

Payout notifications use a stable transition key tied to the payout and its attempt (or approval transition), so a repeated webhook does not create duplicate messages. Notification creation shares the transaction that records the corresponding payout state and ledger movement.

## Operational setup and launch checks

Configure `RESEND_API_KEY`, `EMAIL_FROM` and a public HTTPS `FRONTEND_URL` in the backend secret manager. Do not commit credentials or paste them into the admin UI. Confirm the sender domain and test actual creator inbox delivery before enabling production email. Failed deliveries remain inspectable in `notification_deliveries` and worker monitoring.

Automated tests cover source-key idempotency, creator ownership resolution, currency-formatted amounts, HTML escaping, same-origin links, delivery success/failure, and payout lifecycle notification insertion during the corresponding transactions. Production inbox delivery and browser/device checks remain separate launch tasks.
