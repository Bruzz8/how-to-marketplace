BEGIN;

-- ==========================================
-- 1. FINANCIAL ACCOUNTS
-- ==========================================

CREATE TABLE financial_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    creator_id UUID REFERENCES creator_profiles(id)
        ON DELETE RESTRICT,

    account_code VARCHAR(80) NOT NULL,

    account_type VARCHAR(20) NOT NULL
        CHECK (account_type IN (
            'asset',
            'liability',
            'equity',
            'revenue',
            'expense'
        )),

    account_purpose VARCHAR(40) NOT NULL
        CHECK (account_purpose IN (
            'payment_clearing',
            'creator_pending',
            'creator_available',
            'creator_reserved',
            'creator_paid',
            'platform_commission',
            'platform_cash',
            'refunds',
            'payout_clearing'
        )),

    currency_code CHAR(3) NOT NULL
        CHECK (currency_code ~ '^[A-Z]{3}$'),

    is_active BOOLEAN NOT NULL DEFAULT TRUE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT financial_account_owner_check CHECK (
        (account_purpose IN (
            'creator_pending',
            'creator_available',
            'creator_reserved',
            'creator_paid'
        ) AND creator_id IS NOT NULL)
        OR
        (account_purpose NOT IN (
            'creator_pending',
            'creator_available',
            'creator_reserved',
            'creator_paid'
        ) AND creator_id IS NULL)
    )
);

CREATE UNIQUE INDEX financial_platform_account_unique
    ON financial_accounts(account_code, currency_code)
    WHERE creator_id IS NULL;

CREATE UNIQUE INDEX financial_creator_account_unique
    ON financial_accounts(
        creator_id,
        account_purpose,
        currency_code
    )
    WHERE creator_id IS NOT NULL;

CREATE INDEX financial_accounts_creator_idx
    ON financial_accounts(creator_id);

-- ==========================================
-- 2. LEDGER TRANSACTIONS
-- ==========================================

CREATE TABLE ledger_transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    transaction_reference VARCHAR(120) NOT NULL UNIQUE,

    source_type VARCHAR(40) NOT NULL,
    source_id UUID,

    idempotency_key VARCHAR(180) NOT NULL UNIQUE,

    description TEXT NOT NULL,

    currency_code CHAR(3) NOT NULL
        CHECK (currency_code ~ '^[A-Z]{3}$'),

    transaction_status VARCHAR(20) NOT NULL DEFAULT 'posted'
        CHECK (transaction_status IN (
            'posted',
            'reversed'
        )),

    reversal_of UUID UNIQUE
        REFERENCES ledger_transactions(id)
        ON DELETE RESTRICT,

    created_by UUID REFERENCES app_users(id)
        ON DELETE RESTRICT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT ledger_no_self_reversal CHECK (
        reversal_of IS NULL OR reversal_of <> id
    )
);

CREATE INDEX ledger_source_idx
    ON ledger_transactions(source_type, source_id);

CREATE INDEX ledger_created_idx
    ON ledger_transactions(created_at DESC);

-- ==========================================
-- 3. LEDGER ENTRIES
-- ==========================================

CREATE TABLE ledger_entries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    transaction_id UUID NOT NULL
        REFERENCES ledger_transactions(id)
        ON DELETE RESTRICT,

    account_id UUID NOT NULL
        REFERENCES financial_accounts(id)
        ON DELETE RESTRICT,

    entry_type VARCHAR(10) NOT NULL
        CHECK (entry_type IN ('debit', 'credit')),

    amount_minor BIGINT NOT NULL
        CHECK (amount_minor > 0),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX ledger_entries_transaction_idx
    ON ledger_entries(transaction_id);

CREATE INDEX ledger_entries_account_idx
    ON ledger_entries(account_id, created_at DESC);

-- ==========================================
-- 4. VALIDATE ACCOUNT CURRENCY
-- ==========================================

CREATE FUNCTION validate_ledger_entry_currency()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    transaction_currency CHAR(3);
    account_currency CHAR(3);
BEGIN
    SELECT currency_code
    INTO transaction_currency
    FROM ledger_transactions
    WHERE id = NEW.transaction_id;

    SELECT currency_code
    INTO account_currency
    FROM financial_accounts
    WHERE id = NEW.account_id;

    IF transaction_currency IS NULL
       OR account_currency IS NULL
       OR transaction_currency <> account_currency THEN
        RAISE EXCEPTION
            'Ledger entry and financial account currencies must match';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER ledger_entry_currency_check
BEFORE INSERT OR UPDATE ON ledger_entries
FOR EACH ROW
EXECUTE FUNCTION validate_ledger_entry_currency();

-- ==========================================
-- 5. ENFORCE BALANCED LEDGER TRANSACTIONS
-- ==========================================

CREATE FUNCTION check_ledger_transaction_balance()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    target_transaction_id UUID;
    debit_total NUMERIC;
    credit_total NUMERIC;
    entry_count BIGINT;
BEGIN
    IF TG_TABLE_NAME = 'ledger_transactions' THEN
        target_transaction_id := NEW.id;
    ELSIF TG_OP = 'DELETE' THEN
        target_transaction_id := OLD.transaction_id;
    ELSE
        target_transaction_id := NEW.transaction_id;
    END IF;

    SELECT
        COUNT(*),
        COALESCE(
            SUM(amount_minor) FILTER (WHERE entry_type = 'debit'),
            0
        ),
        COALESCE(
            SUM(amount_minor) FILTER (WHERE entry_type = 'credit'),
            0
        )
    INTO entry_count, debit_total, credit_total
    FROM ledger_entries
    WHERE transaction_id = target_transaction_id;

    IF entry_count < 2 OR debit_total <> credit_total THEN
        RAISE EXCEPTION
            'Ledger transaction % is incomplete or unbalanced',
            target_transaction_id;
    END IF;

    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER ledger_balance_after_transaction
AFTER INSERT ON ledger_transactions
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION check_ledger_transaction_balance();

CREATE CONSTRAINT TRIGGER ledger_balance_after_entry
AFTER INSERT OR UPDATE OR DELETE ON ledger_entries
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION check_ledger_transaction_balance();

-- ==========================================
-- 6. PROTECT LEDGER ENTRIES
-- ==========================================

CREATE FUNCTION prevent_ledger_entry_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION
        'Ledger entries are immutable. Use a reversal or adjustment transaction.';
END;
$$;

CREATE TRIGGER ledger_entries_immutable
BEFORE UPDATE OR DELETE ON ledger_entries
FOR EACH ROW
EXECUTE FUNCTION prevent_ledger_entry_mutation();

-- ==========================================
-- 7. CREATOR PAYOUT BATCHES
-- ==========================================

CREATE TABLE payout_batches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    batch_reference VARCHAR(100) NOT NULL UNIQUE,

    period_start DATE NOT NULL,
    period_end DATE NOT NULL,

    currency_code CHAR(3) NOT NULL
        CHECK (currency_code ~ '^[A-Z]{3}$'),

    status VARCHAR(20) NOT NULL DEFAULT 'draft'
        CHECK (status IN (
            'draft',
            'approved',
            'processing',
            'completed',
            'partially_failed',
            'cancelled'
        )),

    created_by UUID REFERENCES app_users(id)
        ON DELETE RESTRICT,

    approved_by UUID REFERENCES app_users(id)
        ON DELETE RESTRICT,

    approved_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT payout_batch_period_check CHECK (
        period_end >= period_start
    )
);

CREATE INDEX payout_batches_status_idx
    ON payout_batches(status, created_at DESC);

-- ==========================================
-- 8. CREATOR PAYOUTS
-- ==========================================

CREATE TABLE payouts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    payout_reference VARCHAR(120) NOT NULL UNIQUE,

    creator_id UUID NOT NULL
        REFERENCES creator_profiles(id)
        ON DELETE RESTRICT,

    payout_batch_id UUID
        REFERENCES payout_batches(id)
        ON DELETE RESTRICT,

    currency_code CHAR(3) NOT NULL
        CHECK (currency_code ~ '^[A-Z]{3}$'),

    amount_minor BIGINT NOT NULL
        CHECK (amount_minor > 0),

    status VARCHAR(20) NOT NULL DEFAULT 'requested'
        CHECK (status IN (
            'requested',
            'approved',
            'queued',
            'processing',
            'paid',
            'failed',
            'cancelled'
        )),

    request_type VARCHAR(20) NOT NULL
        CHECK (request_type IN (
            'scheduled',
            'early_withdrawal'
        )),

    ledger_transaction_id UUID
        REFERENCES ledger_transactions(id)
        ON DELETE RESTRICT,

    requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    processed_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX payouts_creator_idx
    ON payouts(creator_id, created_at DESC);

CREATE INDEX payouts_status_idx
    ON payouts(status, created_at DESC);

CREATE INDEX payouts_batch_idx
    ON payouts(payout_batch_id);

-- ==========================================
-- 9. PAYOUT ATTEMPTS
-- ==========================================

CREATE TABLE payout_attempts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    payout_id UUID NOT NULL
        REFERENCES payouts(id)
        ON DELETE RESTRICT,

    provider VARCHAR(40) NOT NULL,

    provider_reference VARCHAR(180),

    attempt_number INTEGER NOT NULL
        CHECK (attempt_number >= 1),

    status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN (
            'pending',
            'processing',
            'successful',
            'failed'
        )),

    failure_reason TEXT,

    attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ,

    UNIQUE (payout_id, attempt_number),
    UNIQUE (provider, provider_reference)
);

CREATE INDEX payout_attempts_payout_idx
    ON payout_attempts(payout_id, attempt_number DESC);

COMMIT;
