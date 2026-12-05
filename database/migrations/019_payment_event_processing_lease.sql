BEGIN;

-- A worker lease makes a crash during event verification recoverable.
-- Stale processing rows can be reclaimed safely by another worker after ten minutes.
ALTER TABLE payment_webhook_events
    ADD COLUMN processing_started_at TIMESTAMPTZ;

CREATE INDEX payment_webhook_processing_lease_idx
    ON payment_webhook_events(processing_started_at)
    WHERE processing_status = 'processing';

COMMIT;
