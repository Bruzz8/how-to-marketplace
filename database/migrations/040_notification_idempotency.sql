BEGIN;

-- A stable source key prevents a retried fulfilment transaction from creating
-- duplicate notifications for the same creator sale.
ALTER TABLE notifications
    ADD COLUMN IF NOT EXISTS source_event_key VARCHAR(180);

CREATE UNIQUE INDEX IF NOT EXISTS notifications_source_event_key_idx
    ON notifications(source_event_key)
    WHERE source_event_key IS NOT NULL;

INSERT INTO worker_jobs (job_key, display_name, enabled) VALUES
    ('notification_email', 'Creator and platform notification email delivery', TRUE)
ON CONFLICT (job_key) DO NOTHING;

COMMIT;
