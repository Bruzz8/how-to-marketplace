# HOW TO? — Database Relationships and Business Rules

## 1. Identity

- A user can have multiple assigned roles.
- A creator account has one creator profile.
- Administrative permissions are controlled through roles and permissions.
- Customers can purchase without creating a user account.
- Customer email addresses must be verified before secure purchase access is granted.

## 2. Product Ownership

Products support two ownership types:

- company: owned by YB TECH COMPANY.
- creator: owned by an approved creator.

Products belong to categories and can have multiple versions.

Each version contains ordered lessons.
Lessons can contain text, images and protected video/media references.

Published product versions must remain identifiable for historical purchases.

## 3. Orders and Payments

- An order can contain multiple order items.
- Each order item represents one product purchase.
- Each order can have multiple payment attempts.
- Payment attempts must have unique provider references.
- Payment webhooks must be signature-verified and idempotently processed.
- A payment redirect alone cannot confirm a successful payment.

Each order item stores historical snapshots of:
- Product title
- Product owner
- Creator identity, where applicable
- Unit price
- Currency
- Creator share
- Platform share
- Applicable fee allocation

## 4. Purchases and Access

- A successfully paid order item grants one purchase entitlement.
- Each entitlement is associated with a customer email.
- Entitlements provide lifetime access unless a legitimate legal or administrative restriction applies.
- Access tokens are separate, revocable credentials.
- Tokens can expire or be replaced without deleting the entitlement.
- Token secrets must be stored securely, preferably as hashes.
- Access must be checked on the backend.

## 5. Creator Financial Records

- Creator share: 80%.
- Platform share: 20%.
- Financial calculations use the original transaction currency.
- Currency conversions must record their exchange rate and timestamp.
- Financial history must be auditable.
- Existing ledger entries must not be silently edited or deleted.
- Corrections should use traceable adjustment or reversal entries.
- Refunds and chargebacks must be reflected in financial records.

## 6. Weekly Payouts

- Eligible creator earnings are grouped into weekly payout batches.
- Each payout records its creator, amount, currency, status and provider reference.
- Failed payouts remain traceable and can be retried safely.
- Pending, available, reserved and paid balances must be distinguishable.
- Only eligible settled funds can be included in payouts.
- The internal ledger is the source of truth.

## 7. Product Reviews

- Reviews must be associated with verified purchases.
- A customer must not review a product they have not purchased.
- Review moderation and abuse prevention must be supported.

## 8. Security and Auditability

- Use foreign keys and appropriate unique constraints.
- Use database transactions for financial operations.
- Store payment secrets and provider credentials outside the database source code.
- Restrict access to private media.
- Record sensitive administrative and financial actions.
- Apply role-based authorization on the backend.

## 9. Implementation Status

This document defines logical relationships and business rules.

The next design stage must specify:
- Exact table columns and PostgreSQL data types.
- Primary and foreign keys.
- Unique and check constraints.
- Indexes.
- Financial ledger structure.
- Transaction boundaries.
- Migration and rollback order.

No production SQL should be created until these details are reviewed.
