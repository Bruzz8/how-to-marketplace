const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('user account administration is permission-gated, self-protecting and audited', () => {
  const admin = fs.readFileSync(path.join(__dirname, '../src/routes/admin.js'), 'utf8');
  const auth = fs.readFileSync(path.join(__dirname, '../src/middleware/authenticate.js'), 'utf8');
  const page = fs.readFileSync(path.join(__dirname, '../../frontend/src/pages/AdminUsersPage.jsx'), 'utf8');
  const translations = fs.readFileSync(path.join(__dirname, '../../frontend/src/lib/i18n.js'), 'utf8');
  assert.match(admin, /router\.get\('\/users', requirePermission\('users\.read'\)/);
  assert.match(admin, /router\.patch\('\/users\/:userId\/status', requireRole\('super_admin', 'platform_admin'\), requirePermission\('users\.manage'\)/);
  assert.match(admin, /You cannot suspend or close your own active admin account/);
  assert.match(admin, /The last active super administrator cannot be suspended or closed/);
  assert.match(admin, /user\.account_status_changed/);
  assert.match(auth, /if \(user\.account_status !== 'active'\)/);
  assert.match(page, /t\('userAdmin\.title'\)/);
  assert.match(translations, /'userAdmin\.title':\s*"User and account administration"/);
  assert.match(translations, /'userAdmin\.title':\s*"Usimamizi wa watumiaji na akaunti"/);
});

test('only super administrators can grant or revoke restricted operational roles', () => {
  const admin = fs.readFileSync(path.join(__dirname, '../src/routes/admin.js'), 'utf8');
  const page = fs.readFileSync(path.join(__dirname, '../../frontend/src/pages/AdminUsersPage.jsx'), 'utf8');
  const translations = fs.readFileSync(path.join(__dirname, '../../frontend/src/lib/i18n.js'), 'utf8');
  assert.match(admin, /router\.post\('\/users\/:userId\/roles', requireRole\('super_admin'\), requirePermission\('users\.manage'\)/);
  assert.match(admin, /router\.delete\('\/users\/:userId\/roles\/:roleCode', requireRole\('super_admin'\), requirePermission\('users\.manage'\)/);
  assert.match(admin, /new Set\(\['customer_support', 'content_moderator', 'finance_admin', 'analytics_viewer'\]\)/);
  const roleGrant = admin.match(/const allowedRoles = new Set\(\[[^\]]+\]\);/)?.[0] || '';
  assert.doesNotMatch(roleGrant, /super_admin|platform_admin|'creator'/);
  assert.match(admin, /user\.role_granted/);
  assert.match(admin, /user\.role_revoked/);
  assert.match(page, /t\('userAdmin\.grantRoleTitle'\)/);
  assert.match(page, /t\('userAdmin\.description'\)/);
  assert.match(translations, /Creator roles are assigned only through approved creator onboarding/);
});
