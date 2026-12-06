BEGIN;

CREATE TABLE product_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    request_reference VARCHAR(80) NOT NULL UNIQUE,
    customer_email VARCHAR(320) NOT NULL,
    title VARCHAR(220) NOT NULL,
    description TEXT NOT NULL,
    category VARCHAR(80) NOT NULL,
    requested_language VARCHAR(12) NOT NULL DEFAULT 'en',
    status VARCHAR(24) NOT NULL DEFAULT 'submitted'
        CHECK (status IN ('submitted', 'under_review', 'planned', 'in_progress', 'available', 'declined', 'archived')),
    priority VARCHAR(16) NOT NULL DEFAULT 'normal'
        CHECK (priority IN ('low', 'normal', 'high')),
    is_public BOOLEAN NOT NULL DEFAULT FALSE,
    linked_product_id UUID REFERENCES products(id) ON DELETE RESTRICT,
    moderation_reason TEXT,
    moderated_by UUID REFERENCES app_users(id) ON DELETE RESTRICT,
    moderated_at TIMESTAMPTZ,
    published_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT product_request_title_check CHECK (length(title) BETWEEN 5 AND 220),
    CONSTRAINT product_request_description_check CHECK (length(description) BETWEEN 20 AND 5000)
);

CREATE INDEX product_requests_public_status_idx
    ON product_requests(status, priority, created_at DESC)
    WHERE is_public = TRUE;

CREATE INDEX product_requests_customer_idx
    ON product_requests(LOWER(customer_email), created_at DESC);

CREATE INDEX product_requests_admin_queue_idx
    ON product_requests(status, priority, created_at ASC);

CREATE TABLE product_request_support (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    request_id UUID NOT NULL REFERENCES product_requests(id) ON DELETE RESTRICT,
    customer_email VARCHAR(320) NOT NULL,
    notify_when_available BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX product_request_supporter_unique
    ON product_request_support(request_id, LOWER(customer_email));

CREATE INDEX product_request_support_notify_idx
    ON product_request_support(request_id, notify_when_available)
    WHERE notify_when_available = TRUE;

COMMIT;
