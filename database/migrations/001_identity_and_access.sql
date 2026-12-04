BEGIN;

-- ==========================================
-- 1. APPLICATION USERS
-- ==========================================

CREATE TABLE app_users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    auth_subject TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL,
    display_name VARCHAR(160),

    email_verified_at TIMESTAMPTZ,

    account_status VARCHAR(20) NOT NULL DEFAULT 'active'
        CHECK (account_status IN (
            'active',
            'suspended',
            'closed'
        )),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX app_users_email_unique_idx
    ON app_users (LOWER(email));

-- ==========================================
-- 2. ROLES
-- ==========================================

CREATE TABLE roles (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    code VARCHAR(60) NOT NULL UNIQUE,
    description TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO roles (code, description) VALUES
('super_admin', 'Full platform authority'),
('platform_admin', 'General platform administration'),
('content_moderator', 'Content and creator moderation'),
('customer_support', 'Customer support operations'),
('finance_admin', 'Payments, refunds and payouts'),
('analytics_viewer', 'Platform analytics access'),
('creator', 'External content creator');

-- ==========================================
-- 3. PERMISSIONS
-- ==========================================

CREATE TABLE permissions (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

    code VARCHAR(100) NOT NULL UNIQUE,
    description TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO permissions (code, description) VALUES
('users.read', 'View user records'),
('users.manage', 'Manage user accounts'),
('creators.review', 'Review creator applications'),
('creators.suspend', 'Suspend or reinstate creators'),
('products.moderate', 'Moderate submitted products'),
('support.manage', 'Manage customer support tickets'),
('orders.read', 'View order records'),
('payments.read', 'View payment records'),
('refunds.manage', 'Process authorized refunds'),
('finance.read', 'View financial records'),
('payouts.manage', 'Manage creator payouts'),
('analytics.platform.read', 'View platform analytics'),
('analytics.creator.read', 'View own creator analytics'),
('platform.settings.manage', 'Manage platform configuration'),
('audit.read', 'View administrative audit records');

-- ==========================================
-- 4. ROLE PERMISSIONS
-- ==========================================

CREATE TABLE role_permissions (
    role_id BIGINT NOT NULL
        REFERENCES roles(id) ON DELETE RESTRICT,

    permission_id BIGINT NOT NULL
        REFERENCES permissions(id) ON DELETE RESTRICT,

    PRIMARY KEY (role_id, permission_id)
);

-- Super administrators receive all defined permissions.

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
CROSS JOIN permissions p
WHERE r.code = 'super_admin';

-- Platform administrators receive general operational access.

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN (
    'users.read',
    'users.manage',
    'creators.review',
    'creators.suspend',
    'products.moderate',
    'support.manage',
    'orders.read',
    'analytics.platform.read',
    'platform.settings.manage',
    'audit.read'
)
WHERE r.code = 'platform_admin';

-- Content moderation permissions.

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN (
    'creators.review',
    'creators.suspend',
    'products.moderate'
)
WHERE r.code = 'content_moderator';

-- Customer support permissions.

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN (
    'support.manage',
    'orders.read'
)
WHERE r.code = 'customer_support';

-- Finance permissions.

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code IN (
    'orders.read',
    'payments.read',
    'refunds.manage',
    'finance.read',
    'payouts.manage'
)
WHERE r.code = 'finance_admin';

-- Analytics viewing permissions.

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code = 'analytics.platform.read'
WHERE r.code = 'analytics_viewer';

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code = 'analytics.creator.read'
WHERE r.code = 'creator';

-- ==========================================
-- 5. USER ROLE ASSIGNMENTS
-- ==========================================

CREATE TABLE user_role_assignments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id UUID NOT NULL
        REFERENCES app_users(id) ON DELETE RESTRICT,

    role_id BIGINT NOT NULL
        REFERENCES roles(id) ON DELETE RESTRICT,

    granted_by UUID
        REFERENCES app_users(id) ON DELETE RESTRICT,

    granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    revoked_at TIMESTAMPTZ,

    CHECK (
        revoked_at IS NULL OR revoked_at >= granted_at
    )
);

CREATE UNIQUE INDEX user_active_role_unique_idx
    ON user_role_assignments (user_id, role_id)
    WHERE revoked_at IS NULL;

CREATE INDEX user_role_assignments_user_idx
    ON user_role_assignments (user_id);

-- ==========================================
-- 6. CREATOR PROFILES
-- ==========================================

CREATE TABLE creator_profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    user_id UUID NOT NULL UNIQUE
        REFERENCES app_users(id) ON DELETE RESTRICT,

    public_name VARCHAR(160) NOT NULL,
    legal_name VARCHAR(200),

    country_code CHAR(2),

    preferred_language VARCHAR(12) NOT NULL DEFAULT 'en',
    timezone VARCHAR(80),

    biography TEXT,

    status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN (
            'draft',
            'pending',
            'approved',
            'rejected',
            'suspended'
        )),

    reviewed_by UUID
        REFERENCES app_users(id) ON DELETE RESTRICT,

    reviewed_at TIMESTAMPTZ,
    rejection_reason TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX creator_profiles_status_idx
    ON creator_profiles (status);

CREATE INDEX creator_profiles_country_idx
    ON creator_profiles (country_code);

-- ==========================================
-- 7. CREATOR VERIFICATION DOCUMENTS
-- ==========================================

CREATE TABLE creator_documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    creator_id UUID NOT NULL
        REFERENCES creator_profiles(id) ON DELETE RESTRICT,

    document_type VARCHAR(60) NOT NULL,

    storage_key TEXT NOT NULL UNIQUE,

    content_type VARCHAR(120) NOT NULL,

    size_bytes BIGINT NOT NULL
        CHECK (size_bytes > 0),

    review_status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (review_status IN (
            'pending',
            'approved',
            'rejected'
        )),

    reviewed_by UUID
        REFERENCES app_users(id) ON DELETE RESTRICT,

    reviewed_at TIMESTAMPTZ,
    rejection_reason TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX creator_documents_creator_idx
    ON creator_documents (creator_id);

CREATE INDEX creator_documents_review_status_idx
    ON creator_documents (review_status);

COMMIT;
