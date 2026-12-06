BEGIN;

CREATE TABLE worker_jobs (
    job_key VARCHAR(80) PRIMARY KEY,
    display_name VARCHAR(180) NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    status VARCHAR(24) NOT NULL DEFAULT 'idle'
        CHECK (status IN ('idle', 'running', 'succeeded', 'partial_failure', 'failed', 'disabled')),
    last_started_at TIMESTAMPTZ,
    last_heartbeat_at TIMESTAMPTZ,
    last_finished_at TIMESTAMPTZ,
    last_succeeded_at TIMESTAMPTZ,
    last_failed_at TIMESTAMPTZ,
    consecutive_failures INTEGER NOT NULL DEFAULT 0 CHECK (consecutive_failures >= 0),
    last_error TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE worker_job_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    job_key VARCHAR(80) NOT NULL REFERENCES worker_jobs(job_key) ON DELETE RESTRICT,
    status VARCHAR(24) NOT NULL DEFAULT 'running'
        CHECK (status IN ('running', 'succeeded', 'partial_failure', 'failed')),
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    finished_at TIMESTAMPTZ,
    duration_ms BIGINT,
    claimed_count INTEGER NOT NULL DEFAULT 0,
    succeeded_count INTEGER NOT NULL DEFAULT 0,
    failed_count INTEGER NOT NULL DEFAULT 0,
    error_message TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX worker_job_runs_recent_idx
    ON worker_job_runs(job_key, started_at DESC);

CREATE TABLE worker_job_alerts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    job_key VARCHAR(80) NOT NULL REFERENCES worker_jobs(job_key) ON DELETE RESTRICT,
    severity VARCHAR(16) NOT NULL DEFAULT 'warning'
        CHECK (severity IN ('warning', 'critical')),
    status VARCHAR(16) NOT NULL DEFAULT 'open'
        CHECK (status IN ('open', 'acknowledged', 'resolved')),
    message TEXT NOT NULL,
    acknowledged_by UUID REFERENCES app_users(id) ON DELETE RESTRICT,
    acknowledged_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at TIMESTAMPTZ
);

CREATE INDEX worker_job_alerts_open_idx
    ON worker_job_alerts(status, severity, created_at DESC);

CREATE UNIQUE INDEX worker_job_alerts_one_open_per_job
    ON worker_job_alerts(job_key)
    WHERE status = 'open';

INSERT INTO worker_jobs (job_key, display_name, enabled) VALUES
    ('purchase_email', 'Purchase notification email outbox', TRUE),
    ('customer_access_email', 'Customer purchase access email outbox', TRUE),
    ('paystack_webhook', 'Paystack payment and payout webhook processing', FALSE),
    ('weekly_payout_scheduler', 'Weekly creator payout batch scheduler', FALSE)
ON CONFLICT (job_key) DO NOTHING;

INSERT INTO permissions (code, description)
VALUES ('jobs.manage', 'View background worker health, acknowledge alerts and retry eligible outbox work')
ON CONFLICT (code) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r CROSS JOIN permissions p
WHERE r.code IN ('super_admin', 'platform_admin') AND p.code = 'jobs.manage'
ON CONFLICT (role_id, permission_id) DO NOTHING;

COMMIT;
