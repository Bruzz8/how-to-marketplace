BEGIN;

CREATE TABLE IF NOT EXISTS customer_access_recovery_limits (
    lookup_hash TEXT PRIMARY KEY,
    window_started_at TIMESTAMPTZ NOT NULL,
    attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS customer_access_recovery_limits_updated_idx
    ON customer_access_recovery_limits (updated_at);

COMMIT;
