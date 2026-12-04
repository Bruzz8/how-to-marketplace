BEGIN;

-- Customer identity is intentionally email-based and does not require
-- a platform login. Revoke any customer-role assignments created during
-- the earlier experimental customer-auth flow. The role record is retained
-- for historical foreign-key integrity, but new customer assignments are
-- no longer created by authentication middleware.
UPDATE user_role_assignments ura
SET revoked_at = NOW()
FROM roles r
WHERE ura.role_id = r.id
  AND r.code = 'customer'
  AND ura.revoked_at IS NULL;

COMMIT;
