BEGIN;

ALTER TABLE financial_accounts
    DROP CONSTRAINT IF EXISTS financial_accounts_account_purpose_check;

ALTER TABLE financial_accounts
    ADD CONSTRAINT financial_accounts_account_purpose_check
    CHECK (account_purpose IN (
        'payment_clearing',
        'creator_pending',
        'creator_available',
        'creator_reserved',
        'creator_paid',
        'platform_commission',
        'company_product_revenue',
        'platform_cash',
        'refunds',
        'payout_clearing'
    ));

COMMIT;
