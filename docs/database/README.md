# HOW TO? — Master Database Design Index

Operated by YB TECH COMPANY.

This directory contains the database architecture and design specifications for the HOW TO? global digital knowledge marketplace.

## 1. Core Architecture

- database-design.md
- relationships.md

## 2. Identity and Creators

- identity-and-creators.md

## 3. Product Catalogue and Content

- catalogue-and-content.md

## 4. Commerce and Payments

- commerce-and-payments.md

## 5. Creator Finances and Payouts

- creator-finances-and-payouts.md

## 6. Reviews, Ratings and Trust

- reviews-and-trust.md

## 7. Notifications and Customer Support

- notifications-and-support.md

## 8. Administration and Governance

- admin-operations-and-governance.md

## 9. Analytics and Reporting

- analytics-and-reporting.md

## 10. Internationalization

- internationalization-and-localization.md

## 11. Security and Privacy

- security-and-privacy.md

## 12. Design Principles

The database must:

- Preserve the exact product version purchased by each customer.
- Support account-free customer purchases and secure email access.
- Support company-owned and external creator products.
- Maintain the agreed 80/20 creator/platform revenue split.
- Support weekly payouts and eligible creator-initiated withdrawals.
- Maintain an auditable financial ledger.
- Preserve original transaction currencies and amounts.
- Support international creators and customers.
- Enforce role-based access and data ownership.
- Support genuine analytics and operational reporting.
- Protect private tutorial content.
- Maintain referential integrity and traceable financial records.

## 13. Next Phase

Before creating SQL migrations:

1. Review the complete database design.
2. Identify missing entities and relationships.
3. Resolve conflicting or incomplete requirements.
4. Define primary keys, foreign keys and constraints.
5. Define indexes and uniqueness rules.
6. Define transaction and concurrency requirements.
7. Establish the migration sequence.
8. Review the complete schema before implementation.

No production database schema should be created until this review is complete.

## 14. Supporting Architecture Documents

Located in `docs/architecture/`:

- system-overview.md
- infrastructure-and-deployment.md
- quality-and-testing-strategy.md
