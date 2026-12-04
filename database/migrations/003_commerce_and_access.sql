BEGIN;

-- ==========================================
-- 1. CUSTOMER ORDERS
-- ==========================================

CREATE TABLE orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    order_reference VARCHAR(80) NOT NULL UNIQUE,

    customer_email VARCHAR(320) NOT NULL,
    customer_name VARCHAR(180),

    currency_code CHAR(3) NOT NULL
        CHECK (currency_code ~ '^[A-Z]{3}$'),

    subtotal_minor BIGINT NOT NULL CHECK (subtotal_minor >= 0),
    processing_fee_minor BIGINT NOT NULL DEFAULT 0
        CHECK (processing_fee_minor >= 0),

    total_minor BIGINT NOT NULL CHECK (total_minor >= 0),

    status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN (
            'pending',
            'paid',
            'failed',
            'cancelled',
            'partially_refunded',
            'refunded'
        )),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT order_total_consistency CHECK (
        total_minor = subtotal_minor + processing_fee_minor
    )
);

CREATE INDEX orders_customer_email_idx
    ON orders(LOWER(customer_email));

CREATE INDEX orders_status_created_idx
    ON orders(status, created_at DESC);

-- ==========================================
-- 2. ORDER ITEMS
-- ==========================================

CREATE TABLE order_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    order_id UUID NOT NULL
        REFERENCES orders(id) ON DELETE RESTRICT,

    product_id UUID NOT NULL,
    product_version_id UUID NOT NULL,

    product_title_snapshot VARCHAR(220) NOT NULL,
    version_label_snapshot VARCHAR(80),

    owner_type_snapshot VARCHAR(20) NOT NULL
        CHECK (owner_type_snapshot IN ('company', 'creator')),

    creator_id_snapshot UUID
        REFERENCES creator_profiles(id) ON DELETE RESTRICT,

    unit_price_minor BIGINT NOT NULL CHECK (unit_price_minor >= 0),
    quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity = 1),

    line_total_minor BIGINT NOT NULL CHECK (line_total_minor >= 0),

    creator_share_minor BIGINT NOT NULL DEFAULT 0
        CHECK (creator_share_minor >= 0),

    platform_share_minor BIGINT NOT NULL DEFAULT 0
        CHECK (platform_share_minor >= 0),

    currency_code CHAR(3) NOT NULL
        CHECK (currency_code ~ '^[A-Z]{3}$'),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT order_item_version_product_fk
        FOREIGN KEY (product_id, product_version_id)
        REFERENCES product_versions(product_id, id)
        ON DELETE RESTRICT,

    CONSTRAINT order_item_total_check CHECK (
        line_total_minor = unit_price_minor * quantity
    ),

    CONSTRAINT order_item_share_check CHECK (
        creator_share_minor + platform_share_minor = line_total_minor
    ),

    CONSTRAINT order_item_owner_check CHECK (
        (owner_type_snapshot = 'company'
            AND creator_id_snapshot IS NULL
            AND creator_share_minor = 0)
        OR
        (owner_type_snapshot = 'creator'
            AND creator_id_snapshot IS NOT NULL)
    )
);

CREATE INDEX order_items_order_idx
    ON order_items(order_id);

CREATE INDEX order_items_product_version_idx
    ON order_items(product_version_id);

CREATE INDEX order_items_creator_idx
    ON order_items(creator_id_snapshot);

-- ==========================================
-- 3. PAYMENT TRANSACTIONS
-- ==========================================

CREATE TABLE payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    order_id UUID NOT NULL
        REFERENCES orders(id) ON DELETE RESTRICT,

    provider VARCHAR(40) NOT NULL,
    provider_reference VARCHAR(180) NOT NULL,

    amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),

    currency_code CHAR(3) NOT NULL
        CHECK (currency_code ~ '^[A-Z]{3}$'),

    status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN (
            'pending',
            'successful',
            'failed',
            'abandoned',
            'reversed'
        )),

    provider_transaction_id VARCHAR(180),

    verified_at TIMESTAMPTZ,
    failure_reason TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE (provider, provider_reference)
);

CREATE INDEX payments_order_idx
    ON payments(order_id);

CREATE INDEX payments_status_idx
    ON payments(status, created_at DESC);

-- ==========================================
-- 4. PAYMENT WEBHOOK EVENTS
-- ==========================================

CREATE TABLE payment_webhook_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    provider VARCHAR(40) NOT NULL,
    provider_event_id VARCHAR(220) NOT NULL,

    event_type VARCHAR(120) NOT NULL,

    payload JSONB NOT NULL,

    processing_status VARCHAR(20) NOT NULL DEFAULT 'received'
        CHECK (processing_status IN (
            'received',
            'processing',
            'processed',
            'failed',
            'ignored'
        )),

    processing_attempts INTEGER NOT NULL DEFAULT 0
        CHECK (processing_attempts >= 0),

    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    processed_at TIMESTAMPTZ,
    last_error TEXT,

    UNIQUE (provider, provider_event_id)
);

CREATE INDEX payment_webhook_status_idx
    ON payment_webhook_events(processing_status, received_at);

-- ==========================================
-- 5. PURCHASE ENTITLEMENTS
-- ==========================================

CREATE TABLE purchases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    order_item_id UUID NOT NULL UNIQUE
        REFERENCES order_items(id) ON DELETE RESTRICT,

    customer_email VARCHAR(320) NOT NULL,

    product_id UUID NOT NULL,
    product_version_id UUID NOT NULL,

    entitlement_status VARCHAR(20) NOT NULL DEFAULT 'active'
        CHECK (entitlement_status IN (
            'active',
            'suspended',
            'revoked',
            'refunded'
        )),

    granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT purchase_version_product_fk
        FOREIGN KEY (product_id, product_version_id)
        REFERENCES product_versions(product_id, id)
        ON DELETE RESTRICT
);

CREATE INDEX purchases_customer_email_idx
    ON purchases(LOWER(customer_email));

CREATE INDEX purchases_version_idx
    ON purchases(product_version_id);

CREATE INDEX purchases_status_idx
    ON purchases(entitlement_status);

-- ==========================================
-- 6. SECURE CUSTOMER ACCESS TOKENS
-- ==========================================

CREATE TABLE access_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    purchase_id UUID NOT NULL
        REFERENCES purchases(id) ON DELETE RESTRICT,

    token_hash TEXT NOT NULL UNIQUE,

    expires_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ,

    last_used_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX access_tokens_purchase_idx
    ON access_tokens(purchase_id);

CREATE INDEX access_tokens_expiry_idx
    ON access_tokens(expires_at)
    WHERE revoked_at IS NULL;

-- ==========================================
-- 7. REFUNDS
-- ==========================================

CREATE TABLE refunds (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    payment_id UUID NOT NULL
        REFERENCES payments(id) ON DELETE RESTRICT,

    order_id UUID NOT NULL
        REFERENCES orders(id) ON DELETE RESTRICT,

    provider_refund_reference VARCHAR(180),

    amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),

    currency_code CHAR(3) NOT NULL
        CHECK (currency_code ~ '^[A-Z]{3}$'),

    reason TEXT,

    status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (status IN (
            'pending',
            'processing',
            'successful',
            'failed'
        )),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX refunds_payment_idx
    ON refunds(payment_id);

CREATE INDEX refunds_order_idx
    ON refunds(order_id);

CREATE INDEX refunds_status_idx
    ON refunds(status, created_at DESC);

COMMIT;
