# HOW TO? — Orders, Payments and Purchase Entitlements

## 1. ORDERS

Purpose: Represent a customer's checkout.

Proposed columns:
- id UUID PRIMARY KEY
- customer_email TEXT NOT NULL
- currency_code CHAR(3) NOT NULL
- subtotal_minor BIGINT NOT NULL
- processing_fee_minor BIGINT NOT NULL DEFAULT 0
- total_minor BIGINT NOT NULL
- order_status TEXT NOT NULL
- created_at TIMESTAMPTZ
- updated_at TIMESTAMPTZ
- expires_at TIMESTAMPTZ

Rules:
- Store money as integer minor units, never floating-point values.
- Normalize customer email addresses.
- Validate currency codes.
- Total must reconcile with the order components.
- Pending orders must have an expiry policy.
- Successful orders must not be treated as successful merely because a browser redirects.

## 2. ORDER_ITEMS

Purpose: Preserve each product edition purchased.

Proposed columns:
- id UUID PRIMARY KEY
- order_id UUID REFERENCES orders(id)
- product_id UUID REFERENCES products(id)
- product_version_id UUID REFERENCES product_versions(id)
- product_title_snapshot TEXT NOT NULL
- version_label_snapshot TEXT
- owner_type_snapshot TEXT NOT NULL
- creator_profile_id_snapshot UUID
- unit_price_minor BIGINT NOT NULL
- currency_code CHAR(3) NOT NULL
- creator_share_minor BIGINT NOT NULL DEFAULT 0
- platform_share_minor BIGINT NOT NULL DEFAULT 0
- created_at TIMESTAMPTZ

Rules:
- Every item references the exact product version being purchased.
- Historical title, ownership and financial values must be preserved.
- Enforce the applicable 80/20 split for creator-owned sales.
- Company-owned products do not generate third-party creator commissions.
- Validate that the selected version belongs to the selected product.
- Product changes must not rewrite historical order items.

## 3. PAYMENTS

Purpose: Record payment attempts.

Proposed columns:
- id UUID PRIMARY KEY
- order_id UUID REFERENCES orders(id)
- provider TEXT NOT NULL
- provider_reference TEXT NOT NULL
- provider_transaction_id TEXT
- amount_minor BIGINT NOT NULL
- currency_code CHAR(3) NOT NULL
- payment_status TEXT NOT NULL
- paid_at TIMESTAMPTZ
- verified_at TIMESTAMPTZ
- provider_response JSONB
- created_at TIMESTAMPTZ
- updated_at TIMESTAMPTZ

Payment states:
- pending
- processing
- successful
- failed
- abandoned
- refunded
- partially_refunded

Rules:
- Provider references must be unique.
- One order can have multiple payment attempts.
- A payment must match the expected order amount and currency.
- Verify transactions directly with the provider.
- Never trust frontend payment status claims.
- Preserve transaction history.
- Store only necessary provider response data.
- Never store card numbers, CVV values or payment secrets.

## 4. PAYMENT_WEBHOOK_EVENTS

Purpose: Prevent duplicate or fraudulent event processing.

Proposed columns:
- id UUID PRIMARY KEY
- provider TEXT NOT NULL
- provider_event_id TEXT
- provider_reference TEXT
- event_type TEXT NOT NULL
- payload JSONB
- signature_verified BOOLEAN NOT NULL DEFAULT FALSE
- processing_status TEXT NOT NULL
- received_at TIMESTAMPTZ
- processed_at TIMESTAMPTZ
- error_message TEXT

Rules:
- Verify webhook signatures before trusting event data.
- Deduplicate using provider event identifiers or another reliable event key.
- Process financial updates inside database transactions.
- A retry must not create duplicate purchases or ledger entries.
- Preserve an auditable event history.
- Avoid retaining unnecessary sensitive webhook payload information.

## 5. PURCHASES

Purpose: Grant the customer permanent entitlement to a purchased edition.

Proposed columns:
- id UUID PRIMARY KEY
- order_item_id UUID UNIQUE REFERENCES order_items(id)
- product_id UUID REFERENCES products(id)
- product_version_id UUID REFERENCES product_versions(id)
- customer_email TEXT NOT NULL
- entitlement_status TEXT NOT NULL
- granted_at TIMESTAMPTZ
- created_at TIMESTAMPTZ

Entitlement states:
- active
- revoked
- suspended

Rules:
- A successfully paid order item creates one entitlement.
- Each entitlement references the exact purchased version.
- Lifetime access applies to that purchased version.
- Later major versions require separate purchases.
- An expired access token must not delete an entitlement.
- A legitimate legal restriction or fraud investigation may affect access.
- Entitlements must never be duplicated during webhook retries.

## 6. ACCESS_TOKENS

Purpose: Provide secure email-based access to purchases.

Proposed columns:
- id UUID PRIMARY KEY
- purchase_id UUID REFERENCES purchases(id)
- token_hash TEXT NOT NULL UNIQUE
- expires_at TIMESTAMPTZ
- revoked_at TIMESTAMPTZ
- last_used_at TIMESTAMPTZ
- created_at TIMESTAMPTZ

Rules:
- Generate cryptographically secure random tokens.
- Store token hashes, not plaintext tokens.
- Send the plaintext token only through the intended secure delivery channel.
- Expired or revoked tokens must not authorize access.
- Allow secure replacement and recovery.
- Rate-limit token verification and email requests.
- Verify entitlement status on every protected access request.

## 7. REFUNDS

Purpose: Record full and partial refunds.

Proposed columns:
- id UUID PRIMARY KEY
- payment_id UUID REFERENCES payments(id)
- provider_refund_reference TEXT
- amount_minor BIGINT NOT NULL
- currency_code CHAR(3) NOT NULL
- refund_status TEXT NOT NULL
- reason TEXT
- created_at TIMESTAMPTZ
- completed_at TIMESTAMPTZ

Rules:
- Support full and partial refunds.
- Verify refund outcomes with the payment provider.
- Never silently delete original payment records.
- Create appropriate financial reversals or adjustments.
- Apply entitlement restrictions according to the approved refund policy.
- Preserve a complete audit trail.

## 8. CUSTOMER PAYMENT EXPERIENCE

- Customers can browse without registration.
- Checkout collects the required customer email.
- Clearly display tutorial version, selling price and processing fee.
- Clearly display the total before payment.
- Use only currencies supported for the merchant's active provider configuration.
- Local currency display estimates must be distinguishable from actual checkout currency.
- Provide a clear payment result and recovery process.
- Send secure access instructions after verified payment.

## 9. PAYMENT SECURITY

- Paystack is the initial intended payment provider.
- Keep provider credentials exclusively on the backend.
- Verify webhook signatures.
- Verify transactions server-side.
- Match reference, amount, currency and order.
- Use database transactions for payment and entitlement creation.
- Implement idempotency for all financial processing.
- Reconcile provider transactions against internal records.
- Handle delayed, duplicated, failed and reversed events.
- Never grant access from a browser redirect alone.

## 10. PROCESSING FEES

Confirmed business preference:
- The customer pays the disclosed payment processing fee.

Rules:
- Display the fee separately before checkout.
- Disclose payment-processing fees clearly to the customer. Do not silently deduct them from creator earnings; apply the approved commission and fee-allocation policy.
- Preserve the fee amount as a separate order component.
- Confirm the provider's fee-passing capabilities and applicable rules
  before implementing the final checkout calculation.
- Never invent a provider fee percentage.

## 11. CONFIRMED VERSION ACCESS POLICY

- Purchases grant lifetime access only to the exact purchased version.
- The purchase stores product_version_id.
- Later major versions require separate purchases.
- Existing entitlements remain associated with their original version.
- Access authorization must enforce this rule.

## 12. IMPLEMENTATION STATUS

Logical commerce design documented.
No payment integration or production SQL has been implemented yet.

The next stage must finalize:
- Payment and order state transitions.
- Exact financial constraints.
- Transaction and locking strategy.
- Webhook deduplication strategy.
- Email delivery and token recovery.
- Refund and entitlement policies.
- Paystack merchant configuration and supported currencies.
