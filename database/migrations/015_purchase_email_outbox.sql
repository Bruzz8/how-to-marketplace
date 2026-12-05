BEGIN;

-- One administrative purchase email per paid order, regardless of whether
-- the order contains company-owned or creator-owned products.
CREATE TABLE purchase_email_outbox (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL UNIQUE REFERENCES orders(id) ON DELETE RESTRICT,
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

CREATE INDEX purchase_email_outbox_ready_idx
    ON purchase_email_outbox (next_attempt_at, created_at)
    WHERE status IN ('pending', 'failed');

CREATE INDEX purchase_email_outbox_status_idx
    ON purchase_email_outbox (status, created_at DESC);

COMMIT;
