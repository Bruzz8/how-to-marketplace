BEGIN;

CREATE TABLE product_translations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    locale_code VARCHAR(12) NOT NULL REFERENCES supported_locales(locale_code) ON DELETE RESTRICT,
    draft_title VARCHAR(220) NOT NULL,
    draft_short_description VARCHAR(500),
    draft_description TEXT NOT NULL,
    approved_title VARCHAR(220),
    approved_short_description VARCHAR(500),
    approved_description TEXT,
    status VARCHAR(16) NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'rejected')),
    submitted_by UUID NOT NULL REFERENCES app_users(id) ON DELETE RESTRICT,
    submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reviewed_by UUID REFERENCES app_users(id) ON DELETE RESTRICT,
    reviewed_at TIMESTAMPTZ,
    moderation_notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT product_translation_review_consistency CHECK (
      (reviewed_by IS NULL AND reviewed_at IS NULL)
      OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)
    ),
    CONSTRAINT product_translation_approved_content_consistency CHECK (
      (approved_title IS NULL AND approved_description IS NULL)
      OR (approved_title IS NOT NULL AND approved_description IS NOT NULL)
    ),
    UNIQUE (product_id, locale_code)
);

CREATE INDEX product_translations_review_queue_idx
    ON product_translations(status, submitted_at ASC)
    WHERE status = 'pending';

CREATE INDEX product_translations_public_locale_idx
    ON product_translations(product_id, locale_code, reviewed_at DESC)
    WHERE approved_title IS NOT NULL;

COMMIT;
