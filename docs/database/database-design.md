# HOW TO? — Database Design

## Core Principles

1. PostgreSQL is the primary source of truth.
2. Financial records must be auditable.
3. Payment processing must be idempotent.
4. Customer purchases create lifetime entitlements.
5. Creator earnings and platform commission follow a globally fair, configurable policy using USD-equivalent value tiers and caps; no universal fixed percentage is assumed.
6. Weekly payouts use an internal financial ledger.
7. Products, lessons and versions must support content updates.
8. All important relationships use foreign keys.
9. Sensitive information must be protected.
10. Analytics must use actual database records.

## Planned Tables

### Identity and access
- users
- roles
- user_roles
- creator_profiles
- creator_documents
- audit_logs

### Marketplace catalogue
- categories
- products
- product_versions
- lessons
- lesson_media
- product_reviews

### Orders and payments
- orders
- order_items
- payments
- payment_webhook_events
- refunds

### Purchase access
- purchases
- access_tokens
- reading_progress

### Creator finances
- commissions
- creator_ledger
- payout_batches
- payouts

### Platform operations
- notifications
- social_publications

## Important Relationships

- A user can have one creator profile.
- A creator can publish multiple products.
- A category can contain multiple products.
- A product can have multiple versions.
- A product version can contain multiple lessons.
- An order can contain multiple order items.
- An order can have multiple payment attempts.
- A successful purchase creates a customer entitlement.
- A product sale can create a creator commission.
- Ledger entries record financial movements.
- Payout batches group eligible creator payouts.

## Financial Rules

- Commission rates are determined by the approved value-tier and cap policy.
- The creator share is calculated from the applicable policy and recorded transparently in the ledger.
- Payout frequency: weekly.
- Only eligible funds can be paid out.
- Refunds and chargebacks must be represented in financial records.
- The ledger must preserve a traceable history of transactions.

## Access Rules

- Customers do not need mandatory accounts.
- Purchases are associated with verified customer email addresses.
- Each purchased product grants lifetime entitlement.
- Access tokens are separate from lifetime entitlements.
- Expired or revoked tokens must not destroy purchase history.

## Design Status

This is the initial logical design.
Detailed columns, data types, constraints, indexes, triggers
and migration order must be reviewed before implementation.
