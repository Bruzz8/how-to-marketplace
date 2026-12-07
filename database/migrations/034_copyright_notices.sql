BEGIN;

CREATE TABLE copyright_notices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    reporter_email VARCHAR(320) NOT NULL,
    claimant_name VARCHAR(180) NOT NULL,
    claimant_email VARCHAR(320) NOT NULL,
    rights_owner_name VARCHAR(180) NOT NULL,

    target_type VARCHAR(30) NOT NULL
        CHECK (target_type IN ('product', 'product_version', 'lesson', 'media', 'creator')),
    target_id UUID NOT NULL,

    copyrighted_work_description TEXT NOT NULL,
    infringing_location_url TEXT NOT NULL,

    good_faith_confirmed BOOLEAN NOT NULL DEFAULT FALSE
        CHECK (good_faith_confirmed = TRUE),
    authority_confirmed BOOLEAN NOT NULL DEFAULT FALSE
        CHECK (authority_confirmed = TRUE),

    status VARCHAR(24) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'reviewing', 'takedown_issued', 'rejected')),

    reviewed_by UUID REFERENCES app_users(id) ON DELETE RESTRICT,
    reviewed_at TIMESTAMPTZ,
    decision_reason TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX copyright_notices_status_idx
    ON copyright_notices(status, created_at ASC);

CREATE INDEX copyright_notices_target_idx
    ON copyright_notices(target_type, target_id, created_at DESC);

CREATE INDEX copyright_notices_reporter_idx
    ON copyright_notices(LOWER(reporter_email), created_at DESC);

COMMIT;
