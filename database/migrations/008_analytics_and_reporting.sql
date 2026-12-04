BEGIN;

-- ==========================================
-- 1. ANALYTICS EVENTS
-- ==========================================

CREATE TABLE analytics_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    event_name VARCHAR(100) NOT NULL,

    actor_user_id UUID
        REFERENCES app_users(id) ON DELETE RESTRICT,

    anonymous_visitor_id UUID,
    session_id UUID,

    product_id UUID
        REFERENCES products(id) ON DELETE RESTRICT,

    product_version_id UUID
        REFERENCES product_versions(id) ON DELETE RESTRICT,

    order_id UUID
        REFERENCES orders(id) ON DELETE RESTRICT,

    country_code CHAR(2),

    currency_code CHAR(3),

    event_data JSONB NOT NULL DEFAULT '{}'::JSONB,

    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT analytics_currency_check CHECK (
        currency_code IS NULL OR currency_code ~ '^[A-Z]{3}$'
    ),

    CONSTRAINT analytics_country_check CHECK (
        country_code IS NULL OR country_code ~ '^[A-Z]{2}$'
    )
);

CREATE INDEX analytics_events_name_date_idx
    ON analytics_events(event_name, occurred_at DESC);

CREATE INDEX analytics_events_product_idx
    ON analytics_events(product_id, occurred_at DESC)
    WHERE product_id IS NOT NULL;

CREATE INDEX analytics_events_user_idx
    ON analytics_events(actor_user_id, occurred_at DESC)
    WHERE actor_user_id IS NOT NULL;

CREATE INDEX analytics_events_session_idx
    ON analytics_events(session_id, occurred_at DESC)
    WHERE session_id IS NOT NULL;

CREATE INDEX analytics_events_order_idx
    ON analytics_events(order_id)
    WHERE order_id IS NOT NULL;

CREATE INDEX analytics_events_country_idx
    ON analytics_events(country_code, occurred_at DESC)
    WHERE country_code IS NOT NULL;

-- ==========================================
-- 2. DAILY ANALYTICS ROLLUPS
-- ==========================================

CREATE TABLE analytics_daily_rollups (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    metric_date DATE NOT NULL,

    metric_name VARCHAR(100) NOT NULL,

    dimension_type VARCHAR(60) NOT NULL DEFAULT 'platform',
    dimension_value VARCHAR(180) NOT NULL DEFAULT 'all',

    currency_code CHAR(3),

    metric_value NUMERIC(24, 4) NOT NULL DEFAULT 0,

    source_watermark TIMESTAMPTZ,

    generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT analytics_rollup_currency_check CHECK (
        currency_code IS NULL OR currency_code ~ '^[A-Z]{3}$'
    ),

    CONSTRAINT analytics_rollup_unique UNIQUE (
        metric_date,
        metric_name,
        dimension_type,
        dimension_value,
        currency_code
    )
);

CREATE INDEX analytics_rollups_metric_date_idx
    ON analytics_daily_rollups(metric_name, metric_date DESC);

CREATE INDEX analytics_rollups_dimension_idx
    ON analytics_daily_rollups(
        dimension_type,
        dimension_value,
        metric_date DESC
    );

-- ==========================================
-- 3. SAVED REPORT DEFINITIONS
-- ==========================================

CREATE TABLE saved_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    report_name VARCHAR(180) NOT NULL,

    description TEXT,

    report_type VARCHAR(80) NOT NULL,

    configuration JSONB NOT NULL DEFAULT '{}'::JSONB,

    created_by UUID NOT NULL
        REFERENCES app_users(id) ON DELETE RESTRICT,

    is_shared BOOLEAN NOT NULL DEFAULT FALSE,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX saved_reports_creator_idx
    ON saved_reports(created_by, created_at DESC);

CREATE INDEX saved_reports_shared_idx
    ON saved_reports(is_shared)
    WHERE is_shared = TRUE;

-- ==========================================
-- 4. REPORT EXPORT JOBS
-- ==========================================

CREATE TABLE report_export_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    requested_by UUID NOT NULL
        REFERENCES app_users(id) ON DELETE RESTRICT,

    saved_report_id UUID
        REFERENCES saved_reports(id) ON DELETE RESTRICT,

    report_type VARCHAR(80) NOT NULL,

    export_format VARCHAR(12) NOT NULL
        CHECK (export_format IN ('csv', 'xlsx', 'pdf')),

    filters JSONB NOT NULL DEFAULT '{}'::JSONB,

    status VARCHAR(20) NOT NULL DEFAULT 'queued'
        CHECK (status IN (
            'queued',
            'processing',
            'completed',
            'failed',
            'expired'
        )),

    private_storage_key TEXT,

    failure_reason TEXT,

    requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ
);

CREATE INDEX report_exports_requester_idx
    ON report_export_jobs(requested_by, requested_at DESC);

CREATE INDEX report_exports_status_idx
    ON report_export_jobs(status, requested_at);

COMMIT;
