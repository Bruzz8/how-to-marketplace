BEGIN;

CREATE TABLE platform_settings (
    setting_key VARCHAR(100) PRIMARY KEY,
    setting_value JSONB NOT NULL,
    description VARCHAR(500) NOT NULL,
    updated_by UUID REFERENCES app_users(id) ON DELETE RESTRICT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO platform_settings (setting_key, setting_value, description) VALUES
    ('creator_applications_enabled', 'true'::jsonb, 'Allow new creator applications and onboarding.'),
    ('product_requests_enabled', 'true'::jsonb, 'Allow verified customers to submit and support tutorial/e-book requests.'),
    ('support_tickets_enabled', 'true'::jsonb, 'Allow verified customers to create and reply to support tickets.'),
    ('storefront_announcement', '""'::jsonb, 'Optional public storefront announcement; empty means no announcement.')
ON CONFLICT (setting_key) DO NOTHING;

COMMIT;
