BEGIN;

INSERT INTO permissions (code, description)
VALUES ('payments.reconcile', 'Review and annotate payment reconciliation exceptions')
ON CONFLICT (code) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
CROSS JOIN permissions p
WHERE r.code IN ('super_admin', 'finance_admin')
  AND p.code = 'payments.reconcile'
ON CONFLICT (role_id, permission_id) DO NOTHING;

COMMIT;
