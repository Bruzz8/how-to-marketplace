BEGIN;

-- Platform administrators are explicitly permitted to operate creator payouts.
-- Keep this narrower than finance.read: the payout queue does not grant access
-- to the full finance analytics and payment records.
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code = 'payouts.manage'
WHERE r.code = 'platform_admin'
ON CONFLICT (role_id, permission_id) DO NOTHING;

COMMIT;
