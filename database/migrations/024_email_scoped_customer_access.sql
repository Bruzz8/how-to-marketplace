BEGIN;

ALTER TABLE customer_access_sessions
    ADD COLUMN IF NOT EXISTS customer_email TEXT;

UPDATE customer_access_sessions s
SET customer_email = pu.customer_email
FROM purchases pu
WHERE pu.id = s.purchase_id
  AND s.customer_email IS NULL;

ALTER TABLE customer_access_sessions
    ALTER COLUMN customer_email SET NOT NULL;

CREATE INDEX IF NOT EXISTS customer_access_sessions_email_active_idx
    ON customer_access_sessions (LOWER(customer_email), expires_at)
    WHERE revoked_at IS NULL;

COMMIT;
