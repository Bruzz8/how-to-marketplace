BEGIN;

ALTER TABLE purchase_email_outbox
  DROP CONSTRAINT IF EXISTS purchase_email_outbox_status_check,
  ADD CONSTRAINT purchase_email_outbox_status_check
    CHECK (status IN ('pending', 'processing', 'sent', 'failed', 'dead', 'delivered', 'delayed', 'bounced', 'complained', 'suppressed'));

ALTER TABLE customer_access_email_outbox
  DROP CONSTRAINT IF EXISTS customer_access_email_outbox_status_check,
  ADD CONSTRAINT customer_access_email_outbox_status_check
    CHECK (status IN ('pending', 'processing', 'sent', 'failed', 'dead', 'delivered', 'delayed', 'bounced', 'complained', 'suppressed'));

ALTER TABLE notification_deliveries
  DROP CONSTRAINT IF EXISTS notification_deliveries_status_check,
  ADD CONSTRAINT notification_deliveries_status_check
    CHECK (status IN ('pending', 'processing', 'sent', 'delivered', 'failed', 'dead', 'delayed', 'bounced', 'complained', 'suppressed'));

CREATE TABLE email_delivery_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    provider VARCHAR(40) NOT NULL DEFAULT 'resend',
    provider_event_id VARCHAR(180) NOT NULL,
    event_type VARCHAR(80) NOT NULL,
    provider_email_id VARCHAR(180),
    recipient_hash CHAR(64),
    processing_status VARCHAR(20) NOT NULL DEFAULT 'received'
      CHECK (processing_status IN ('received', 'applied', 'unmatched', 'ignored', 'failed')),
    processing_error TEXT,
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    processed_at TIMESTAMPTZ,
    CONSTRAINT email_delivery_events_provider_event_unique UNIQUE (provider, provider_event_id)
);

CREATE INDEX email_delivery_events_email_idx
  ON email_delivery_events(provider_email_id, received_at DESC)
  WHERE provider_email_id IS NOT NULL;

CREATE INDEX email_delivery_events_status_idx
  ON email_delivery_events(processing_status, received_at DESC);

COMMIT;
