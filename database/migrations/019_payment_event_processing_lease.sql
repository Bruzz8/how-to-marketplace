BEGIN;

-- A worker lease makes a crash during event verification recoverable.
ALTER TABLE payment_webhook_events
    ADD COLUMN processing_started_at TIMESTAMPTZ;

-- Recover rows that were already stuck in processing before leases existed.
UPDATE payment_webhook_events
SET processing_started_at = NOW() - INTERVAL '11 minutes'
WHERE processing_status = 'processing'
  AND processing_started_at IS NULL;

CREATE INDEX payment_webhook_processing_lease_idx
    ON payment_webhook_events(processing_started_at)
    WHERE processing_status = 'processing';

COMMIT;
