BEGIN;

CREATE TABLE creator_payout_destinations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    creator_id UUID NOT NULL REFERENCES creator_profiles(id) ON DELETE RESTRICT,
    provider VARCHAR(40) NOT NULL CHECK (provider = 'paystack'),
    provider_recipient_code VARCHAR(120) NOT NULL UNIQUE,
    destination_type VARCHAR(30) NOT NULL CHECK (destination_type = 'mobile_money'),
    currency_code CHAR(3) NOT NULL CHECK (currency_code = 'KES'),
    provider_bank_code VARCHAR(40) NOT NULL,
    masked_account VARCHAR(32) NOT NULL,
    account_last4 CHAR(4) NOT NULL,
    verification_status VARCHAR(20) NOT NULL DEFAULT 'active'
        CHECK (verification_status IN ('active', 'inactive', 'failed')),
    creator_confirmed_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX creator_payout_destination_one_active_currency
    ON creator_payout_destinations(creator_id, provider, currency_code)
    WHERE verification_status = 'active';

CREATE INDEX creator_payout_destinations_creator_idx
    ON creator_payout_destinations(creator_id, created_at DESC);

COMMIT;
