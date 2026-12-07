BEGIN;

ALTER TABLE access_tokens
    ADD COLUMN IF NOT EXISTS consumed_at TIMESTAMPTZ;

ALTER TABLE access_tokens
    ALTER COLUMN expires_at SET DEFAULT (NOW() + INTERVAL '30 minutes');

ALTER TABLE customer_access_email_outbox
    ADD COLUMN IF NOT EXISTS encrypted_access_token TEXT;

CREATE TABLE IF NOT EXISTS customer_access_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    purchase_id UUID NOT NULL REFERENCES purchases(id) ON DELETE RESTRICT,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_used_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS customer_access_sessions_active_idx
    ON customer_access_sessions (token_hash, expires_at)
    WHERE revoked_at IS NULL;

COMMIT;
