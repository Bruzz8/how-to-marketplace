BEGIN;

ALTER TABLE payments
    ADD COLUMN last_provider_check_at TIMESTAMPTZ,
    ADD COLUMN provider_check_attempts INTEGER NOT NULL DEFAULT 0
        CHECK (provider_check_attempts >= 0);

CREATE INDEX payments_stale_reconciliation_idx
    ON payments(initialized_at, last_provider_check_at)
    WHERE status = 'pending' AND initialized_at IS NOT NULL;

COMMIT;
