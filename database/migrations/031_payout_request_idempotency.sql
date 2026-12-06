BEGIN;

ALTER TABLE payouts
    ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(180);

CREATE UNIQUE INDEX IF NOT EXISTS payouts_idempotency_key_unique
    ON payouts(idempotency_key)
    WHERE idempotency_key IS NOT NULL;

COMMIT;
