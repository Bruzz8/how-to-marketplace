BEGIN;

-- ==========================================
-- 1. PLATFORM SETTINGS
-- ==========================================

CREATE TABLE platform_settings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    setting_key VARCHAR(160) NOT NULL UNIQUE,
    setting_value JSONB NOT NULL,

    description TEXT,

    is_sensitive BOOLEAN NOT NULL DEFAULT FALSE,
    is_public BOOLEAN NOT NULL DEFAULT FALSE,

    updated_by UUID REFERENCES app_users(id)
        ON DELETE RESTRICT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT public_setting_not_sensitive CHECK (
        NOT (is_public AND is_sensitive)
    )
);

CREATE INDEX platform_settings_public_idx
    ON platform_settings(is_public)
    WHERE is_public = TRUE;

-- ==========================================
-- 2. AUDIT LOGS
-- ==========================================

CREATE TABLE audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    actor_user_id UUID
        REFERENCES app_users(id) ON DELETE RESTRICT,

    actor_type VARCHAR(20) NOT NULL
        CHECK (actor_type IN (
            'user',
            'system',
            'service'
        )),

    action VARCHAR(120) NOT NULL,

    entity_type VARCHAR(80) NOT NULL,
    entity_id UUID,

    description TEXT,

    before_data JSONB,
    after_data JSONB,

    ip_address INET,
    user_agent TEXT,

    correlation_id UUID,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT audit_actor_check CHECK (
        (actor_type = 'user' AND actor_user_id IS NOT NULL)
        OR
        (actor_type IN ('system', 'service')
            AND actor_user_id IS NULL)
    )
);

CREATE INDEX audit_logs_actor_idx
    ON audit_logs(actor_user_id, created_at DESC);

CREATE INDEX audit_logs_entity_idx
    ON audit_logs(entity_type, entity_id, created_at DESC);

CREATE INDEX audit_logs_action_idx
    ON audit_logs(action, created_at DESC);

CREATE INDEX audit_logs_correlation_idx
    ON audit_logs(correlation_id)
    WHERE correlation_id IS NOT NULL;

-- Audit history must not be edited or deleted.
CREATE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION
        'Audit logs are immutable and cannot be changed or deleted';
END;
$$;

CREATE TRIGGER audit_logs_immutable
BEFORE UPDATE OR DELETE ON audit_logs
FOR EACH ROW
EXECUTE FUNCTION prevent_audit_log_mutation();

-- ==========================================
-- 3. ADMIN OPERATION APPROVALS
-- ==========================================

CREATE TABLE admin_operation_approvals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    operation_reference VARCHAR(120) NOT NULL UNIQUE,

    operation_type VARCHAR(100) NOT NULL,

    target_type VARCHAR(80) NOT NULL,
    target_id UUID,

    requested_by UUID NOT NULL
        REFERENCES app_users(id) ON DELETE RESTRICT,

    approved_by UUID
        REFERENCES app_users(id) ON DELETE RESTRICT,

    request_reason TEXT NOT NULL,

    operation_details JSONB NOT NULL,

    status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN (
            'pending',
            'approved',
            'rejected',
            'executed',
            'cancelled',
            'expired'
        )),

    requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reviewed_at TIMESTAMPTZ,
    executed_at TIMESTAMPTZ,

    expires_at TIMESTAMPTZ,

    CONSTRAINT admin_approval_separation CHECK (
        approved_by IS NULL OR approved_by <> requested_by
    ),

    CONSTRAINT admin_approval_review_check CHECK (
        status NOT IN ('approved', 'rejected')
        OR (
            approved_by IS NOT NULL
            AND reviewed_at IS NOT NULL
        )
    ),

    CONSTRAINT admin_operation_execution_check CHECK (
        status <> 'executed'
        OR (
            approved_by IS NOT NULL
            AND executed_at IS NOT NULL
        )
    )
);

CREATE INDEX admin_operation_status_idx
    ON admin_operation_approvals(status, requested_at DESC);

CREATE INDEX admin_operation_requester_idx
    ON admin_operation_approvals(requested_by, requested_at DESC);

-- ==========================================
-- 4. LEGAL DOCUMENT VERSIONS
-- ==========================================

CREATE TABLE legal_documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    document_type VARCHAR(40) NOT NULL
        CHECK (document_type IN (
            'terms_of_service',
            'privacy_policy',
            'creator_agreement',
            'refund_policy',
            'content_policy',
            'cookie_policy'
        )),

    version VARCHAR(40) NOT NULL,

    language_code VARCHAR(12) NOT NULL DEFAULT 'en',

    title VARCHAR(220) NOT NULL,

    content TEXT NOT NULL,

    status VARCHAR(20) NOT NULL DEFAULT 'draft'
        CHECK (status IN (
            'draft',
            'published',
            'superseded',
            'withdrawn'
        )),

    published_at TIMESTAMPTZ,

    created_by UUID NOT NULL
        REFERENCES app_users(id) ON DELETE RESTRICT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE (document_type, version, language_code)
);

CREATE INDEX legal_documents_published_idx
    ON legal_documents(document_type, language_code, published_at DESC)
    WHERE status = 'published';

-- ==========================================
-- 5. LEGAL DOCUMENT ACCEPTANCES
-- ==========================================

CREATE TABLE legal_document_acceptances (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    legal_document_id UUID NOT NULL
        REFERENCES legal_documents(id) ON DELETE RESTRICT,

    user_id UUID
        REFERENCES app_users(id) ON DELETE RESTRICT,

    customer_email VARCHAR(320),

    acceptance_context VARCHAR(40) NOT NULL
        CHECK (acceptance_context IN (
            'creator_registration',
            'creator_upload',
            'customer_purchase',
            'account_registration',
            'other'
        )),

    accepted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    ip_address INET,
    user_agent TEXT,

    CONSTRAINT legal_acceptance_identity_check CHECK (
        user_id IS NOT NULL OR customer_email IS NOT NULL
    )
);

CREATE INDEX legal_acceptances_user_idx
    ON legal_document_acceptances(user_id, accepted_at DESC);

CREATE INDEX legal_acceptances_email_idx
    ON legal_document_acceptances(LOWER(customer_email), accepted_at DESC)
    WHERE customer_email IS NOT NULL;

CREATE INDEX legal_acceptances_document_idx
    ON legal_document_acceptances(legal_document_id);

COMMIT;
