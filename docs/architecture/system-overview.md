# HOW TO? — System Architecture

## 1. Project Identity

Product: HOW TO?
Parent company: YB TECH COMPANY
Purpose: A global marketplace for practical digital learning content.

HOW TO? allows customers to discover and purchase step-by-step
tutorials, guides, e-books and other digital learning resources.

The marketplace supports both company-owned content and
approved third-party creator content.

## 2. User Roles

### Customers
- Browse and search tutorials without mandatory registration.
- Purchase tutorials securely.
- Receive access through secure email links.
- Enjoy lifetime access to purchased content.
- Read tutorials through the protected online reader.

### Creators
- Register and create creator profiles.
- Submit tutorials for approval.
- Manage approved products.
- View sales, commissions and earnings.
- Track weekly payouts.

### Administrators
- Manage users, creators and products.
- Review and approve creator submissions.
- Manage orders, payments and refunds.
- Monitor platform commissions and creator payouts.
- View platform analytics and audit records.

## 3. Technology Stack

Frontend:
- React
- Vite
- Responsive, accessible user interface

Backend:
- Node.js
- Express.js
- REST API

Database:
- PostgreSQL
- Neon-hosted database

Payments:
- Paystack initially
- Provider-independent payment architecture

Media:
- Private media storage
- Authorized media delivery

Authentication:
- Secure authentication for administrators and creators.
- Customers use secure email-based purchase access.

## 4. Core Marketplace Rules

- Customers receive lifetime access to purchased tutorials.
- Customer registration is not mandatory for purchasing.
- Commission rates must follow an approved, globally fair policy using USD-equivalent value tiers and caps.
- Do not assume a universal fixed percentage; creator earnings are calculated from the applicable approved policy.
- Creator payouts are scheduled weekly.
- The first tutorial submitted by a creator requires administrator approval.
- Payment confirmation must happen on the backend.
- Payment webhooks must be verified and processed idempotently.
- Protected content must never rely on hidden frontend links alone.

## 5. Payment Lifecycle

1. Customer selects a tutorial.
2. Backend creates a pending order.
3. Backend calculates the payable amount and disclosed fees.
4. Backend initializes Paystack checkout.
5. Customer completes payment.
6. Backend receives and verifies payment confirmation.
7. Backend validates the transaction.
8. Backend records the successful payment.
9. Backend grants lifetime purchase entitlement.
10. Customer receives a secure access email.

A browser redirect alone must never grant purchase access.

## 6. Content Protection

- Tutorials are read on the HOW TO? platform.
- Ordinary direct downloads are not provided.
- Protected content is delivered through authorized requests.
- Access links must be secure, revocable and recoverable.
- Personalized watermarks may discourage redistribution.
- Browser-based screenshot prevention cannot be guaranteed.

## 7. Financial Architecture

The internal financial ledger is the source of truth.

It must record:
- Gross sales
- Payment processing fees
- Refunds and adjustments
- Platform commissions
- Creator earnings
- Payouts
- Outstanding balances

The 80/20 split is calculated before any additional deductions
that are explicitly defined in the applicable creator agreement.

## 8. International Readiness

The platform must support:
- Multiple countries and regions.
- Localized currency display.
- Supported payment currencies.
- Time zones.
- International phone numbers.
- Scalable language support.

Displayed currency estimates must not be confused with
currencies actually supported at checkout.

## 9. Quality Requirements

- Secure by design.
- Responsive across mobile, tablet and desktop.
- Accessible user interfaces.
- SEO-friendly public storefront.
- Real database-backed analytics.
- Reliable payment and payout reconciliation.
- Maintainable modular architecture.
- Auditable administrative and financial actions.

## 10. Development Principle

Every major module must be designed, implemented and tested
before dependent modules are built on top of it.

No fabricated sales, earnings, analytics or payment statuses.
