BEGIN;

-- Persist the provider checkout URL and use a short-lived claim to prevent
-- concurrent duplicate initialization requests for the same payment.
ALTER TABLE payments
    ADD COLUMN authorization_url TEXT,
    ADD COLUMN initialized_at TIMESTAMPTZ,
    ADD COLUMN initialization_started_at TIMESTAMPTZ,
    ADD COLUMN initialization_attempts INTEGER NOT NULL DEFAULT 0
        CHECK (initialization_attempts >= 0),
    ADD COLUMN last_initialization_error TEXT;

CREATE INDEX payments_initialization_lease_idx
    ON payments(initialization_started_at)
    WHERE initialization_started_at IS NOT NULL;

COMMIT;
