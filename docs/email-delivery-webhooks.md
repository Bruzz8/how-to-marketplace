# Resend delivery webhooks and email recovery

HOW TO? sends transactional messages through Resend. API acceptance is recorded separately from actual recipient-server delivery. The application stores the Resend email ID, receives signed delivery events, and keeps a durable, idempotent event record.

## Production configuration

1. Configure a verified sending domain and the sender address used by `EMAIL_FROM` in Resend.
2. Deploy the backend over HTTPS.
3. In the Resend dashboard, create a webhook pointing to:
   `https://YOUR_API_HOST/api/email/resend/webhook`
4. Subscribe to `email.delivered`, `email.delivery_delayed`, `email.failed`, `email.bounced`, `email.complained`, and `email.suppressed`.
5. Copy the endpoint's signing secret into the backend environment as `RESEND_WEBHOOK_SECRET`. Never commit this value or put it in frontend configuration.
6. Keep `RESEND_API_KEY`, `EMAIL_FROM`, and `FRONTEND_URL` configured on the backend. Customer purchase-access email additionally requires `ACCESS_TOKEN_SECRET`.
7. Send a controlled test message and confirm its Resend email ID appears in the corresponding outbox, then confirm the delivery event is recorded in `email_delivery_events`.

The webhook receiver is intentionally disabled with HTTP 503 until `RESEND_WEBHOOK_SECRET` is configured. It must receive the unmodified raw request body.

## Signature and replay protection

The receiver verifies the Svix headers `svix-id`, `svix-timestamp`, and `svix-signature` using HMAC-SHA256 over the exact raw body and a five-minute timestamp window. Signatures are compared in constant time. Invalid signatures, stale timestamps, missing secrets and malformed payloads are rejected before database writes.

The `svix-id` is the provider-event idempotency key. Duplicate event deliveries are acknowledged without applying state changes again. The event table stores only the event ID, type, Resend email ID, a one-way recipient hash and processing metadata; it does not store the full email body or recipient address.

If a webhook arrives before the sending worker saves the Resend email ID, it is stored as unmatched. The sending worker reconciles unmatched events immediately after it saves the provider reference, preventing a fast webhook from being lost. Resend API HTTP 408, 429 and 5xx failures are retryable; other 4xx rejections are dead-lettered without repeated automatic attempts.

## Delivery-state behavior

| Resend event | Application behavior |
| --- | --- |
| `email.delivered` | Mark matching outbox/delivery records delivered. Clear the encrypted one-time customer access token only after delivery confirmation. |
| `email.delivery_delayed` | Record delayed status and do not send a duplicate while Resend is still retrying delivery. |
| `email.failed` | Record a retryable failure and schedule the application outbox for another attempt after five minutes. |
| `email.bounced` | Mark the email terminally bounced. Do not automatically retry the same recipient. Alert active super/platform administrators. |
| `email.complained` | Mark the email terminally complained. Do not automatically retry. Alert active super/platform administrators. |
| `email.suppressed` | Mark the email terminally suppressed. Do not automatically retry. Alert active super/platform administrators. |

Permanent delivery outcomes are not eligible for the ordinary worker retry action. Administrators must review the recipient and cause before any separate recovery. Payout transfers are unrelated and are never retried by email recovery.

For customer purchase-access messages, the encrypted one-time token remains encrypted in the outbox after provider acceptance and is cleared when Resend confirms delivery. The token hash remains the authoritative verifier; the email event never grants access by itself.

## Operational verification checklist

- [ ] Sending domain is verified and the sender address is authorized.
- [ ] Backend has `RESEND_API_KEY`, `EMAIL_FROM`, `FRONTEND_URL`, `ACCESS_TOKEN_SECRET` and `RESEND_WEBHOOK_SECRET` where applicable.
- [ ] Resend webhook is configured with the exact production HTTPS URL and the six delivery event types above.
- [ ] Test a delivered email and confirm outbox state becomes `delivered`.
- [ ] Use Resend test mode or an approved test recipient to verify delayed, failed, bounced, complained and suppressed event handling.
- [ ] Confirm duplicate webhook delivery does not duplicate state changes or admin alerts.
- [ ] Confirm a permanent bounce creates an in-app admin alert and is not automatically requeued.
- [ ] Confirm customer access token ciphertext is cleared only after delivery confirmation.
- [ ] Confirm the administrator inbox receives the operational email alerts and review the Resend event log.

## References

- Resend webhooks overview: https://resend.com/features/webhooks
- Resend webhook event types and delivery states: https://resend.com/migrate/mailgun
- Svix signature verification and replay protection: https://docs.svix.com/receiving/verifying-payloads/how
