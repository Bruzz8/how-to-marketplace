BEGIN;

-- platform_settings is created by migration 007_admin_operations_and_governance.sql.
-- This migration adds the four operational defaults to that canonical schema.
-- Keep the insert idempotent so existing administrator-edited values are preserved.

INSERT INTO platform_settings (setting_key, setting_value, description) VALUES
    ('creator_applications_enabled', 'true'::jsonb, 'Allow new creator applications and onboarding.'),
    ('product_requests_enabled', 'true'::jsonb, 'Allow verified customers to submit and support tutorial/e-book requests.'),
    ('support_tickets_enabled', 'true'::jsonb, 'Allow verified customers to create and reply to support tickets.'),
    ('storefront_announcement', '""'::jsonb, 'Optional public storefront announcement; empty means no announcement.')
ON CONFLICT (setting_key) DO NOTHING;

COMMIT;
