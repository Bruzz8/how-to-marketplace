BEGIN;

CREATE UNIQUE INDEX IF NOT EXISTS payout_batches_period_currency_unique
    ON payout_batches(period_start, period_end, currency_code);

CREATE UNIQUE INDEX IF NOT EXISTS payouts_batch_creator_currency_unique
    ON payouts(payout_batch_id, creator_id, currency_code)
    WHERE payout_batch_id IS NOT NULL;

COMMIT;
