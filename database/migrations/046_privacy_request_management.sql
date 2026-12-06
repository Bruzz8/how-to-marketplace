BEGIN;

INSERT INTO permissions (code, description)
VALUES ('privacy.manage', 'Review and resolve data subject privacy requests')
ON CONFLICT (code) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON p.code = 'privacy.manage'
WHERE r.code IN ('super_admin', 'platform_admin')
ON CONFLICT (role_id, permission_id) DO NOTHING;

CREATE INDEX IF NOT EXISTS data_subject_requests_assigned_idx
  ON data_subject_requests(assigned_to, status, received_at)
  WHERE assigned_to IS NOT NULL;

CREATE INDEX IF NOT EXISTS data_subject_requests_reference_idx
  ON data_subject_requests(request_reference);

COMMIT;
