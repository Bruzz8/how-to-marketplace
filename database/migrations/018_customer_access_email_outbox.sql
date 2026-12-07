BEGIN;

CREATE TABLE customer_access_email_outbox (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    purchase_id UUID NOT NULL UNIQUE REFERENCES purchases(id) ON DELETE RESTRICT,
    recipient_email VARCHAR(320) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'processing', 'sent', 'failed', 'dead')),
    attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_error TEXT,
    provider_reference VARCHAR(180),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sent_at TIMESTAMPTZ
);

CREATE INDEX customer_access_email_outbox_ready_idx
    ON customer_access_email_outbox (next_attempt_at, created_at)
    WHERE status IN ('pending', 'failed');

CREATE INDEX customer_access_email_outbox_status_idx
    ON customer_access_email_outbox (status, created_at DESC);

COMMIT;
