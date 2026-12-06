# HOW TO? — Creator Finances and Payout Architecture

## 1. CONFIRMED COMMERCIAL RULES

- Eligible creator-owned product sales use the confirmed 80% creator / 20% platform split.
- The split is applied to the immutable order-item line total in integer minor units; the creator share is floored to a whole minor unit and the platform receives the remainder.
- Company-owned product sales do not generate creator commissions.
- Creator payouts: weekly scheduled processing plus creator-initiated early withdrawals from eligible available balances.
- Payment processing fees are intended to be paid separately by customers.
- The internal financial ledger is the source of truth.
- All monetary calculations use integer minor units.
- Each currency must be accounted for separately.

The 80/20 split applies to eligible creator-owned product sales.

Company-owned products do not generate third-party creator commissions.

## 2. FINANCIAL ACCOUNTS

Purpose: Represent the financial accounts used by the internal ledger.

Proposed columns:
- id UUID PRIMARY KEY
- account_code TEXT UNIQUE NOT NULL
- account_name TEXT NOT NULL
- account_type TEXT NOT NULL
- owner_creator_id UUID REFERENCES creator_profiles(id)
- currency_code CHAR(3) NOT NULL
- created_at TIMESTAMPTZ

Account types:
- asset
- liability
- revenue
- expense
- clearing

Examples:
- Payment processor clearing account.
- Company-owned product revenue account.
- Creator pending payable account.
- Creator available payable account.
- Creator payout clearing account.
- Platform commission revenue account.
- Company-owned product revenue account (separate from creator commission).
- Customer processing-fee clearing account.

Rules:
- Accounts must have defined currencies.
- Balances must be derived from ledger entries.
- Different currencies must never be added together without a recorded conversion.
- Account definitions and ownership must be controlled by trusted backend processes.

## 3. LEDGER_TRANSACTIONS

Purpose: Group related financial movements.

Proposed columns:
- id UUID PRIMARY KEY
- transaction_reference TEXT UNIQUE NOT NULL
- transaction_type TEXT NOT NULL
- source_type TEXT NOT NULL
- source_id UUID
- description TEXT
- idempotency_key TEXT UNIQUE NOT NULL
- created_at TIMESTAMPTZ
- created_by UUID REFERENCES users(id)

Transaction types:
- sale
- commission
- settlement
- payout
- chargeback
- adjustment
- reversal
- fee

Rules:
- Transactions must be created through trusted backend services.
- Duplicate source events must not create duplicate postings.
- Posted transactions must be immutable.
- Corrections require explicit reversal or adjustment transactions.

## 4. LEDGER_ENTRIES

Purpose: Record individual debit and credit movements.

Proposed columns:
- id UUID PRIMARY KEY
- transaction_id UUID REFERENCES ledger_transactions(id)
- account_id UUID REFERENCES financial_accounts(id)
- entry_type TEXT NOT NULL
- amount_minor BIGINT NOT NULL
- currency_code CHAR(3) NOT NULL
- created_at TIMESTAMPTZ

Entry types:
- debit
- credit

Rules:
- Every entry must have a positive amount.
- Every transaction must balance: total debits equal total credits
  for each currency.
- Ledger entries must never be silently edited or deleted.
- Enforce account and entry currency consistency.
- Financial posting must happen inside database transactions.
- A transaction cannot be posted with incomplete entries.

## 5. CREATOR EARNINGS LIFECYCLE

The `creator_financial_balances` view exposes pending, available, reserved and paid balances by creator and currency, derived from `financial_account_balances` and immutable ledger entries. Verified creator sales initially credit pending earnings. Only explicit balanced ledger transfers may release funds to available or reserve them; no settlement delay or hold policy is assumed until the owner approves it.

Earnings should be divided into meaningful balance states.

### Pending
Money allocated to a creator but not yet eligible for payout.

Examples:
- Newly verified sales.
- Funds within an approved settlement or risk-review period.

### Available
Settled earnings that have passed the applicable eligibility checks.

### Reserved
Available funds temporarily held for a legitimate reason.

Examples:
- Verified provider dispute exposure where an approved operational process requires a hold.
- Compliance review.

### Paid
Funds successfully transferred to the creator.

Rules:
- Balances are calculated from ledger entries.
- Dashboard balances must never be manually fabricated.
- Failed payouts must not be counted as successfully paid.
- Holds and releases must be traceable.
- No customer refund workflow or refund-processing ledger feature is permitted.

## 6. PAYOUT_BATCHES

Purpose: Group creator payouts into scheduled weekly batches.

Proposed columns:
- id UUID PRIMARY KEY
- batch_reference TEXT UNIQUE NOT NULL
- scheduled_for TIMESTAMPTZ NOT NULL
- period_start TIMESTAMPTZ
- period_end TIMESTAMPTZ
- batch_status TEXT NOT NULL
- created_at TIMESTAMPTZ
- completed_at TIMESTAMPTZ

Batch states:
- draft
- reviewing
- approved
- processing
- completed
- partially_completed
- failed
- cancelled

Rules:
- A batch groups eligible payouts.
- A batch must have a defined reporting period.
- Approval and execution must be controlled.
- Batch totals must reconcile with individual payouts.
- Retrying a batch must not duplicate successful transfers.

## 7. PAYOUTS

Purpose: Represent the amount owed and transferred to an individual creator.

Proposed columns:
- id UUID PRIMARY KEY
- payout_batch_id UUID REFERENCES payout_batches(id)
- creator_profile_id UUID REFERENCES creator_profiles(id)
- amount_minor BIGINT NOT NULL
- currency_code CHAR(3) NOT NULL
- payout_status TEXT NOT NULL
- destination_reference TEXT
- provider_reference TEXT
- requested_at TIMESTAMPTZ
- completed_at TIMESTAMPTZ
- created_at TIMESTAMPTZ

Payout states:
- pending
- approved
- processing
- paid
- failed
- cancelled

Rules:
- Each payout belongs to one creator.
- Amount must be positive.
- Currency must match the payout obligation.
- Payout destination details must be protected.
- A failed transfer remains traceable.
- Only confirmed successful transfers are recorded as paid.
- Payouts must reconcile with ledger movements.

## 8. PAYOUT_ATTEMPTS

Purpose: Preserve individual attempts to execute a payout.

Proposed columns:
- id UUID PRIMARY KEY
- payout_id UUID REFERENCES payouts(id)
- provider TEXT NOT NULL
- provider_reference TEXT
- attempt_number INTEGER NOT NULL
- attempt_status TEXT NOT NULL
- response_summary JSONB
- attempted_at TIMESTAMPTZ
- completed_at TIMESTAMPTZ

Rules:
- Retain every attempt.
- Use idempotency protections.
- Never assume a timeout means a transfer failed.
- Verify ambiguous outcomes with the provider.
- Avoid duplicate transfers when retrying.

## 9. WEEKLY PAYOUT WORKFLOW

1. Identify creators with positive available balances, separately by currency.
2. Lock each creator/currency available account and re-read its ledger balance.
3. Reserve the exact available amount through a balanced ledger transfer to creator_reserved.
4. Generate an idempotent draft weekly payout batch and linked payout records.
5. Reconcile the batch against ledger balances.
6. Authorize the batch through the admin operations workflow.
7. Verify payout destination eligibility.
8. Execute provider transfers after provider integration is enabled.
9. Verify each transfer outcome and preserve every attempt.
10. Post confirmed payout completion to the ledger.
11. Update creator payout history and statements.
12. Notify creators of results.

The weekly batch-preparation worker uses UTC Monday-Sunday periods and remains disabled unless PAYOUT_SCHEDULER_ENABLED=true. It prepares drafts and reserves available funds; it does not transfer money.

## 10. FINAL-SALE POLICY AND DISPUTES

- Customer purchases are final; no refund request, refund approval, refund processing or refund-ledger reversal workflow is to be built.
- Genuine customer complaints or provider-initiated payment disputes must be handled through the separately approved complaint/dispute process, not a refund feature.
- Original financial entries remain immutable; any legitimate accounting correction must use a separately authorized adjustment or reversal process that does not implement customer refunds.

## 11. FINANCIAL ANALYTICS

Creator dashboards should calculate:
- Gross product sales.
- Creator commissions earned.
- Pending earnings.
- Available earnings.
- Reserved earnings.
- Total successfully paid.
- Chargeback/dispute adjustments, if later approved by policy.
- Payout history.
- Sales trends.

Admin dashboards should calculate:
- Total platform sales.
- Platform commission revenue.
- Creator liabilities.
- Pending and available creator balances.
- Total payouts.
- Failed payouts.
- Provider-initiated disputes and chargebacks.
- Payment reconciliation differences.

Every metric must originate from real records.

## 12. SECURITY AND RECONCILIATION

- Only authorized backend services can post financial entries.
- Financial posting must use database transactions.
- Use locking or equivalent concurrency controls when reserving balances.
- Enforce idempotency for payment and payout operations.
- Reconcile provider balances and transfers.
- Protect payout destination information.
- Record administrative financial actions.
- Never allow frontend requests to directly change earnings.

## 13. IMPLEMENTATION STATUS

Implemented on the feature branch:
- Immutable double-entry ledger posting for verified paid orders.
- Creator/platform revenue attribution and per-currency balances.
- Ledger-derived pending, available, reserved and paid balances.
- Weekly payout batch preparation with available-balance reservation.
- Creator early-withdrawal requests with idempotency, account locking and balanced ledger reservations.
- Initial Paystack Kenya mobile-money recipient onboarding, behind PAYSTACK_PAYOUTS_ENABLED and server-side credentials.
- A guarded Paystack KES transfer/verification API adapter with separate PAYSTACK_PAYOUT_TRANSFERS_ENABLED and PAYSTACK_PAYOUT_LIVE_ENABLED environment gates.
- Admin-approved payout orchestration with durable attempt references, same-reference retry after ambiguous network failures, and new attempts only after definitive failure review and re-approval.
- Finance-admin and platform-admin payout queue, approval and explicit send controls with a dedicated payouts.manage permission and audit records.
- Signed transfer webhook persistence, provider API verification, reserved-to-paid settlement, failed-transfer traceability without automatic release of reserved funds, and paid-to-available correction after confirmed reversals.
- Creator payout history and currency-separated statements, including paginated individual payout records and provider-attempt details.

Implemented but not yet production-verified:
- Real PostgreSQL concurrency, locking, immutable-ledger trigger and reconciliation tests.
- Paystack sandbox recipient onboarding, transfer execution, signed webhook delivery, ambiguous timeout behavior and failure/reversal end-to-end tests.
- Creator statement ownership/isolation against real database records and browser/device accessibility testing.
- Merchant Transfers eligibility, identity/KYC provider selection and jurisdiction-specific approval remain owner decisions.
- Settlement/release policy for moving pending earnings to available remains unapproved and must not be guessed.

No live payout transfers are enabled by default; no real money has been sent.

## 14. CONFIRMED CREATOR WITHDRAWAL POLICY

Decision: Weekly scheduled payouts AND creator-initiated withdrawals.

- Weekly payout processing remains the normal payout schedule.
- Creators may request early withdrawals at any time.
- Early withdrawals require sufficient available earnings.
- Pending earnings cannot be withdrawn.
- Reserved earnings cannot be withdrawn.
- Every withdrawal must be recorded in the financial ledger.
- Withdrawal requests must use concurrency-safe balance reservation.
- Failed transfers remain traceable and recoverable.
- A failed payout must not be counted as successfully paid.
- Creators must see withdrawal status and transaction history.

This is a confirmed business requirement.


## Paystack payout destination onboarding

Paystack is the selected creator payout provider. The initial implementation supports only Kenyan mobile-money destinations in KES:
- The backend fetches currently active mobile-money providers from Paystack.
- Creators explicitly confirm the destination number belongs to them.
- Kenyan numbers are normalized before the Paystack recipient request.
- The application stores the Paystack recipient code, masked account number, last four digits and provider metadata; it does not persist the full phone number.
- Recipient registration does not initiate a transfer.
- Paystack's recipient active flag is not identity verification or KYC approval.

The setup endpoints remain disabled unless PAYSTACK_PAYOUTS_ENABLED=true and a server-side PAYSTACK_SECRET_KEY is configured. The owner must first confirm YB TECH COMPANY is eligible for Paystack Transfers and complete required merchant onboarding. Do not enable live payout transfers until recipient verification, identity/KYC requirements, admin approval, webhook reconciliation and recovery controls are implemented and tested.
