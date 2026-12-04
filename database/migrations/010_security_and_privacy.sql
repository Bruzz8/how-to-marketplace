BEGIN;

-- ==========================================
-- 1. SECURITY EVENTS
-- ==========================================

CREATE TABLE security_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id UUID REFERENCES app_users(id)
        ON DELETE RESTRICT,

    event_type VARCHAR(100) NOT NULL,

    severity VARCHAR(20) NOT NULL DEFAULT 'info'
        CHECK (severity IN (
            'info',
            'low',
            'medium',
            'high',
            'critical'
        )),

    ip_address INET,
    user_agent TEXT,

    event_details JSONB NOT NULL DEFAULT '{}'::JSONB,

    correlation_id UUID,

    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX security_events_type_idx
    ON security_events(event_type, occurred_at DESC);

CREATE INDEX security_events_severity_idx
    ON security_events(severity, occurred_at DESC);

CREATE INDEX security_events_user_idx
    ON security_events(user_id, occurred_at DESC)
    WHERE user_id IS NOT NULL;

-- ==========================================
-- 2. PRIVACY AND DATA SUBJECT REQUESTS
-- ==========================================

CREATE TABLE data_subject_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    request_reference VARCHAR(100) NOT NULL UNIQUE,

    user_id UUID REFERENCES app_users(id)
        ON DELETE RESTRICT,

    requester_email VARCHAR(320) NOT NULL,

    request_type VARCHAR(30) NOT NULL
        CHECK (request_type IN (
            'access',
            'correction',
            'deletion',
            'portability',
            'restriction',
            'objection',
            'other'
        )),

    description TEXT,

    status VARCHAR(20) NOT NULL DEFAULT 'received'
        CHECK (status IN (
            'received',
            'identity_verification',
            'in_progress',
            'completed',
            'rejected',
            'cancelled'
        )),

    assigned_to UUID REFERENCES app_users(id)
        ON DELETE RESTRICT,

    resolution_notes TEXT,

    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    due_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,

    CONSTRAINT privacy_request_completion_check CHECK (
        status <> 'completed' OR completed_at IS NOT NULL
    )
);

CREATE INDEX data_subject_requests_status_idx
    ON data_subject_requests(status, received_at);

CREATE INDEX data_subject_requests_email_idx
    ON data_subject_requests(LOWER(requester_email));

-- ==========================================
-- 3. PRIVACY CONSENTS
-- ==========================================

CREATE TABLE privacy_consents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id UUID REFERENCES app_users(id)
        ON DELETE RESTRICT,

    customer_email VARCHAR(320),

    consent_type VARCHAR(60) NOT NULL
        CHECK (consent_type IN (
            'marketing_email',
            'marketing_sms',
            'analytics',
            'personalization',
            'optional_cookies',
            'other'
        )),

    consent_version VARCHAR(40) NOT NULL,

    is_granted BOOLEAN NOT NULL,

    collection_method VARCHAR(40) NOT NULL,

    ip_address INET,
    user_agent TEXT,

    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT privacy_consent_identity_check CHECK (
        user_id IS NOT NULL OR customer_email IS NOT NULL
    )
);

CREATE INDEX privacy_consents_user_idx
    ON privacy_consents(user_id, consent_type, recorded_at DESC);

CREATE INDEX privacy_consents_email_idx
    ON privacy_consents(LOWER(customer_email), consent_type, recorded_at DESC)
    WHERE customer_email IS NOT NULL;

-- ==========================================
-- 4. DATA RETENTION POLICIES
-- ==========================================

CREATE TABLE data_retention_policies (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    data_category VARCHAR(100) NOT NULL UNIQUE,

    retention_days INTEGER
        CHECK (retention_days IS NULL OR retention_days >= 0),

    retention_reason TEXT NOT NULL,

    deletion_method VARCHAR(40) NOT NULL
        CHECK (deletion_method IN (
            'hard_delete',
            'anonymize',
            'archive',
            'manual_review'
        )),

    is_active BOOLEAN NOT NULL DEFAULT TRUE,

    reviewed_by UUID REFERENCES app_users(id)
        ON DELETE RESTRICT,

    reviewed_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX data_retention_active_idx
    ON data_retention_policies(is_active);

-- ==========================================
-- 5. FILE SECURITY SCANS
-- ==========================================

CREATE TABLE file_security_scans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    storage_key TEXT NOT NULL,

    scan_provider VARCHAR(100) NOT NULL,

    scan_reference VARCHAR(180),

    scan_status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (scan_status IN (
            'pending',
            'clean',
            'infected',
            'suspicious',
            'failed'
        )),

    detected_file_type VARCHAR(120),

    detected_threats JSONB NOT NULL DEFAULT '[]'::JSONB,

    scanned_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE (storage_key, scan_provider, id)
);

CREATE INDEX file_security_scans_status_idx
    ON file_security_scans(scan_status, created_at);

CREATE INDEX file_security_scans_storage_idx
    ON file_security_scans(storage_key);

-- ==========================================
-- 6. PROTECTED MEDIA ACCESS AUDIT
-- ==========================================

CREATE TABLE media_access_audit (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id UUID REFERENCES app_users(id)
        ON DELETE RESTRICT,

    purchase_id UUID REFERENCES purchases(id)
        ON DELETE RESTRICT,

    lesson_id UUID REFERENCES lessons(id)
        ON DELETE RESTRICT,

    media_storage_key TEXT,

    access_type VARCHAR(30) NOT NULL
        CHECK (access_type IN (
            'lesson_view',
            'image_view',
            'video_stream',
            'access_denied'
        )),

    access_result VARCHAR(20) NOT NULL
        CHECK (access_result IN (
            'allowed',
            'denied'
        )),

    ip_address INET,

    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX media_access_purchase_idx
    ON media_access_audit(purchase_id, occurred_at DESC)
    WHERE purchase_id IS NOT NULL;

CREATE INDEX media_access_user_idx
    ON media_access_audit(user_id, occurred_at DESC)
    WHERE user_id IS NOT NULL;

CREATE INDEX media_access_time_idx
    ON media_access_audit(occurred_at DESC);

-- ==========================================
-- 7. API IDEMPOTENCY RECORDS
-- ==========================================

CREATE TABLE api_idempotency_keys (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    actor_user_id UUID REFERENCES app_users(id)
        ON DELETE RESTRICT,

    operation_scope VARCHAR(160) NOT NULL,

    idempotency_key VARCHAR(180) NOT NULL,

    request_hash CHAR(64) NOT NULL,

    status VARCHAR(20) NOT NULL DEFAULT 'processing'
        CHECK (status IN (
            'processing',
            'completed',
            'failed'
        )),

    response_status INTEGER,
    response_body JSONB,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    expires_at TIMESTAMPTZ NOT NULL,

    CONSTRAINT idempotency_request_hash_check CHECK (
        request_hash ~ '^[a-fA-F0-9]{64}$'
    ),

    CONSTRAINT idempotency_response_check CHECK (
        status <> 'completed'
        OR response_status IS NOT NULL
    )
);

CREATE UNIQUE INDEX api_idempotency_actor_unique
    ON api_idempotency_keys(
        actor_user_id,
        operation_scope,
        idempotency_key
    )
    WHERE actor_user_id IS NOT NULL;

CREATE UNIQUE INDEX api_idempotency_anonymous_unique
    ON api_idempotency_keys(
        operation_scope,
        idempotency_key
    )
    WHERE actor_user_id IS NULL;

CREATE INDEX api_idempotency_expiry_idx
    ON api_idempotency_keys(expires_at);

COMMIT;
