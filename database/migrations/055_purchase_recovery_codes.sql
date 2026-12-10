BEGIN;

CREATE TABLE IF NOT EXISTS purchase_recovery_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_reference TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  code_hash CHAR(64) NOT NULL,
  request_ip INET,
  attempts SMALLINT NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS purchase_recovery_email_created_idx
  ON purchase_recovery_codes (LOWER(customer_email), created_at DESC);
CREATE INDEX IF NOT EXISTS purchase_recovery_ip_created_idx
  ON purchase_recovery_codes (request_ip, created_at DESC);
CREATE INDEX IF NOT EXISTS purchase_recovery_expiry_idx
  ON purchase_recovery_codes (expires_at)
  WHERE consumed_at IS NULL;

COMMIT;
