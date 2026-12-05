BEGIN;

-- Dedicated authority for the company's own catalogue, separate from
-- creator product moderation. Existing super administrators and platform
-- administrators receive this capability; creator roles do not.
INSERT INTO permissions (code, description)
VALUES ('company_products.manage', 'Create and manage company-owned catalogue products')
ON CONFLICT (code) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code = 'company_products.manage'
WHERE r.code IN ('super_admin', 'platform_admin')
ON CONFLICT (role_id, permission_id) DO NOTHING;

COMMIT;
