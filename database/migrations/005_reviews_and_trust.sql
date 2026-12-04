BEGIN;

-- ==========================================
-- 1. ENFORCE PURCHASE-REVIEW RELATIONSHIPS
-- ==========================================

ALTER TABLE purchases
ADD CONSTRAINT purchases_review_reference_unique
UNIQUE (id, product_id, product_version_id);

-- ==========================================
-- 2. VERIFIED PRODUCT REVIEWS
-- ==========================================

CREATE TABLE product_reviews (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    purchase_id UUID NOT NULL UNIQUE,

    product_id UUID NOT NULL,
    product_version_id UUID NOT NULL,

    rating SMALLINT NOT NULL
        CHECK (rating BETWEEN 1 AND 5),

    title VARCHAR(180),
    review_text TEXT,

    status VARCHAR(20) NOT NULL DEFAULT 'published'
        CHECK (status IN (
            'published',
            'under_review',
            'hidden',
            'removed'
        )),

    creator_response TEXT,
    creator_responded_at TIMESTAMPTZ,

    reviewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT review_verified_purchase_fk
        FOREIGN KEY (
            purchase_id,
            product_id,
            product_version_id
        )
        REFERENCES purchases(
            id,
            product_id,
            product_version_id
        )
        ON DELETE RESTRICT
);

CREATE INDEX product_reviews_product_idx
    ON product_reviews(product_id, status);

CREATE INDEX product_reviews_version_idx
    ON product_reviews(product_version_id);

CREATE INDEX product_reviews_rating_idx
    ON product_reviews(rating);

-- ==========================================
-- 3. REVIEW REPORTS
-- ==========================================

CREATE TABLE review_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    review_id UUID NOT NULL
        REFERENCES product_reviews(id)
        ON DELETE RESTRICT,

    reporter_email VARCHAR(320),

    reason VARCHAR(40) NOT NULL
        CHECK (reason IN (
            'fake_review',
            'spam',
            'abuse',
            'conflict_of_interest',
            'irrelevant',
            'other'
        )),

    details TEXT,

    status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN (
            'pending',
            'reviewing',
            'resolved',
            'dismissed'
        )),

    reviewed_by UUID REFERENCES app_users(id)
        ON DELETE RESTRICT,

    reviewed_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX review_reports_status_idx
    ON review_reports(status, created_at DESC);

CREATE INDEX review_reports_review_idx
    ON review_reports(review_id);

-- ==========================================
-- 4. CONTENT REPORTS
-- ==========================================

CREATE TABLE content_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    reporter_user_id UUID
        REFERENCES app_users(id) ON DELETE RESTRICT,

    reporter_email VARCHAR(320),

    target_type VARCHAR(30) NOT NULL
        CHECK (target_type IN (
            'product',
            'product_version',
            'lesson',
            'media',
            'creator'
        )),

    target_id UUID NOT NULL,

    reason VARCHAR(40) NOT NULL
        CHECK (reason IN (
            'copyright',
            'misleading',
            'unsafe',
            'inappropriate',
            'spam',
            'fraud',
            'other'
        )),

    description TEXT NOT NULL,

    status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN (
            'pending',
            'reviewing',
            'resolved',
            'dismissed'
        )),

    assigned_to UUID REFERENCES app_users(id)
        ON DELETE RESTRICT,

    resolved_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX content_reports_status_idx
    ON content_reports(status, created_at DESC);

CREATE INDEX content_reports_target_idx
    ON content_reports(target_type, target_id);

-- ==========================================
-- 5. MODERATION ACTION HISTORY
-- ==========================================

CREATE TABLE moderation_actions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    moderator_id UUID NOT NULL
        REFERENCES app_users(id) ON DELETE RESTRICT,

    target_type VARCHAR(30) NOT NULL
        CHECK (target_type IN (
            'product',
            'product_version',
            'lesson',
            'media',
            'creator',
            'review',
            'report'
        )),

    target_id UUID NOT NULL,

    action VARCHAR(40) NOT NULL
        CHECK (action IN (
            'approved',
            'rejected',
            'suspended',
            'restored',
            'hidden',
            'removed',
            'warning_issued',
            'report_dismissed',
            'other'
        )),

    reason TEXT NOT NULL,

    internal_notes TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX moderation_actions_target_idx
    ON moderation_actions(target_type, target_id, created_at DESC);

CREATE INDEX moderation_actions_moderator_idx
    ON moderation_actions(moderator_id, created_at DESC);

COMMIT;
