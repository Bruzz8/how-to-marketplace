const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('user account administration is permission-gated, self-protecting and audited', () => {
  const admin = fs.readFileSync(path.join(__dirname, '../src/routes/admin.js'), 'utf8');
  const auth = fs.readFileSync(path.join(__dirname, '../src/middleware/authenticate.js'), 'utf8');
  const page = fs.readFileSync(path.join(__dirname, '../../frontend/src/pages/AdminUsersPage.jsx'), 'utf8');
  assert.match(admin, /router\.get\('\/users', requirePermission\('users\.read'\)/);
  assert.match(admin, /router\.patch\('\/users\/:userId\/status', requireRole\('super_admin', 'platform_admin'\), requirePermission\('users\.manage'\)/);
  assert.match(admin, /You cannot suspend or close your own active admin account/);
  assert.match(admin, /The last active super administrator cannot be suspended or closed/);
  assert.match(admin, /user\.account_status_changed/);
  assert.match(auth, /if \(user\.account_status !== 'active'\)/);
  assert.match(page, /User and account administration/);
});

test('only super administrators can grant or revoke restricted operational roles', () => {
  const admin = fs.readFileSync(path.join(__dirname, '../src/routes/admin.js'), 'utf8');
  const page = fs.readFileSync(path.join(__dirname, '../../frontend/src/pages/AdminUsersPage.jsx'), 'utf8');
  assert.match(admin, /router\.post\('\/users\/:userId\/roles', requireRole\('super_admin'\), requirePermission\('users\.manage'\)/);
  assert.match(admin, /router\.delete\('\/users\/:userId\/roles\/:roleCode', requireRole\('super_admin'\), requirePermission\('users\.manage'\)/);
  assert.match(admin, /new Set\(\['customer_support', 'content_moderator', 'finance_admin', 'analytics_viewer'\]\)/);
  const roleGrant = admin.slice(admin.indexOf("const allowedRoles = new Set(", admin.indexOf("router.post('/users/:userId/roles'")), admin.indexOf(';', admin.indexOf("const allowedRoles = new Set(", admin.indexOf("router.post('/users/:userId/roles'"))) + 1);
  assert.doesNotMatch(roleGrant, /super_admin|platform_admin|'creator'/);
  assert.match(admin, /user\.role_granted/);
  assert.match(admin, /user\.role_revoked/);
  assert.match(page, /Grant operational role/);
  assert.match(page, /Creator roles are assigned only through approved creator onboarding/);
});
