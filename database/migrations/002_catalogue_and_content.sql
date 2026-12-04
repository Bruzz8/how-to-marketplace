BEGIN;

-- ==========================================
-- 1. PRODUCT CATEGORIES
-- ==========================================

CREATE TABLE categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    parent_id UUID REFERENCES categories(id)
        ON DELETE RESTRICT,

    name VARCHAR(120) NOT NULL,
    slug VARCHAR(140) NOT NULL UNIQUE,
    description TEXT,

    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    display_order INTEGER NOT NULL DEFAULT 0,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX categories_parent_idx
    ON categories(parent_id);

CREATE INDEX categories_active_idx
    ON categories(is_active);

-- ==========================================
-- 2. PRODUCTS
-- ==========================================

CREATE TABLE products (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    owner_type VARCHAR(20) NOT NULL
        CHECK (owner_type IN ('company', 'creator')),

    creator_id UUID REFERENCES creator_profiles(id)
        ON DELETE RESTRICT,

    created_by UUID NOT NULL
        REFERENCES app_users(id) ON DELETE RESTRICT,

    title VARCHAR(220) NOT NULL,
    slug VARCHAR(240) NOT NULL UNIQUE,

    short_description VARCHAR(500),
    description TEXT,

    cover_image_key TEXT,

    language_code VARCHAR(12) NOT NULL DEFAULT 'en',

    moderation_status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (moderation_status IN (
            'pending',
            'approved',
            'rejected',
            'suspended'
        )),

    publication_status VARCHAR(20) NOT NULL DEFAULT 'draft'
        CHECK (publication_status IN (
            'draft',
            'published',
            'unpublished',
            'archived'
        )),

    reviewed_by UUID REFERENCES app_users(id)
        ON DELETE RESTRICT,

    reviewed_at TIMESTAMPTZ,
    moderation_notes TEXT,

    published_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT products_owner_consistency CHECK (
        (owner_type = 'company' AND creator_id IS NULL)
        OR
        (owner_type = 'creator' AND creator_id IS NOT NULL)
    )
);

CREATE INDEX products_creator_idx
    ON products(creator_id);

CREATE INDEX products_status_idx
    ON products(moderation_status, publication_status);

CREATE INDEX products_created_by_idx
    ON products(created_by);

-- ==========================================
-- 3. PRODUCT CATEGORY ASSIGNMENTS
-- ==========================================

CREATE TABLE product_categories (
    product_id UUID NOT NULL
        REFERENCES products(id) ON DELETE CASCADE,

    category_id UUID NOT NULL
        REFERENCES categories(id) ON DELETE RESTRICT,

    assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    PRIMARY KEY (product_id, category_id)
);

CREATE INDEX product_categories_category_idx
    ON product_categories(category_id);

-- ==========================================
-- 4. PRODUCT VERSIONS
-- ==========================================

CREATE TABLE product_versions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    product_id UUID NOT NULL
        REFERENCES products(id) ON DELETE RESTRICT,

    major_version INTEGER NOT NULL CHECK (major_version >= 1),
    minor_version INTEGER NOT NULL DEFAULT 0 CHECK (minor_version >= 0),
    patch_version INTEGER NOT NULL DEFAULT 0 CHECK (patch_version >= 0),

    version_label VARCHAR(80),

    release_notes TEXT,

    price_minor BIGINT NOT NULL DEFAULT 0
        CHECK (price_minor >= 0),

    currency_code CHAR(3) NOT NULL DEFAULT 'USD'
        CHECK (currency_code ~ '^[A-Z]{3}$'),

    is_free BOOLEAN NOT NULL DEFAULT FALSE,

    status VARCHAR(20) NOT NULL DEFAULT 'draft'
        CHECK (status IN (
            'draft',
            'submitted',
            'approved',
            'published',
            'rejected',
            'archived'
        )),

    submitted_at TIMESTAMPTZ,
    approved_at TIMESTAMPTZ,
    published_at TIMESTAMPTZ,

    created_by UUID NOT NULL
        REFERENCES app_users(id) ON DELETE RESTRICT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT product_version_unique
        UNIQUE (
            product_id,
            major_version,
            minor_version,
            patch_version
        ),

    CONSTRAINT product_version_price_consistency CHECK (
        (is_free = TRUE AND price_minor = 0)
        OR
        (is_free = FALSE AND price_minor > 0)
    ),

    UNIQUE (product_id, id)
);

CREATE INDEX product_versions_product_idx
    ON product_versions(product_id);

CREATE INDEX product_versions_status_idx
    ON product_versions(status);

-- ==========================================
-- 5. TUTORIAL LESSONS
-- ==========================================

CREATE TABLE lessons (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    product_version_id UUID NOT NULL
        REFERENCES product_versions(id) ON DELETE RESTRICT,

    title VARCHAR(220) NOT NULL,
    introduction TEXT,

    lesson_type VARCHAR(30) NOT NULL DEFAULT 'text'
        CHECK (lesson_type IN (
            'text',
            'video',
            'mixed'
        )),

    content TEXT,

    display_order INTEGER NOT NULL
        CHECK (display_order >= 1),

    estimated_minutes INTEGER
        CHECK (estimated_minutes IS NULL OR estimated_minutes >= 0),

    is_preview BOOLEAN NOT NULL DEFAULT FALSE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE (product_version_id, display_order)
);

CREATE INDEX lessons_version_idx
    ON lessons(product_version_id);

-- ==========================================
-- 6. LESSON MEDIA
-- ==========================================

CREATE TABLE lesson_media (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    lesson_id UUID NOT NULL
        REFERENCES lessons(id) ON DELETE RESTRICT,

    media_type VARCHAR(20) NOT NULL
        CHECK (media_type IN (
            'image',
            'video',
            'document'
        )),

    storage_key TEXT NOT NULL UNIQUE,

    original_filename VARCHAR(255),
    content_type VARCHAR(120) NOT NULL,

    size_bytes BIGINT NOT NULL
        CHECK (size_bytes > 0),

    display_order INTEGER NOT NULL DEFAULT 1
        CHECK (display_order >= 1),

    caption TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE (lesson_id, display_order)
);

CREATE INDEX lesson_media_lesson_idx
    ON lesson_media(lesson_id);

COMMIT;
