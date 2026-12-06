const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const migration = fs.readFileSync(path.join(__dirname, '../../database/migrations/033_platform_admin_payout_permission.sql'), 'utf8');
const routes = fs.readFileSync(path.join(__dirname, '../src/routes/admin.js'), 'utf8');
const dashboard = fs.readFileSync(path.join(__dirname, '../../frontend/src/pages/AdminDashboard.jsx'), 'utf8');

test('platform administrators receive payout-management permission without full finance-read access', () => {
  assert.match(migration, /p\.code = 'payouts\.manage'[\s\S]*?WHERE r\.code = 'platform_admin'/);
  assert.match(migration, /ON CONFLICT \(role_id, permission_id\) DO NOTHING/);
  const permissionGrant = migration.slice(migration.indexOf('INSERT INTO role_permissions'));
  assert.doesNotMatch(permissionGrant, /finance\\.read/);
});

test('all admin payout queue, approval and send endpoints enforce payout-management permission', () => {
  assert.match(routes, /router\.get\('\/payouts', financePayoutRoles, requirePermission\('payouts\.manage'\)/);
  assert.match(routes, /router\.patch\('\/payouts\/:payoutId\/approve', financePayoutRoles, requirePermission\('payouts\.manage'\)/);
  assert.match(routes, /router\.post\('\/payouts\/:payoutId\/send', financePayoutRoles, requirePermission\('payouts\.manage'\)/);
});

test('admin payout queue visibility and loading use the same payouts.manage permission', () => {
  assert.match(dashboard, /result\.permissions\?\.includes\('payouts\.manage'\)[\s\S]*?apiRequest\('\/api\/admin\/payouts'\)/);
  assert.match(dashboard, /const canManagePayouts = permissions\.includes\('payouts\.manage'\)/);
  assert.match(dashboard, /canManagePayouts && <article className="workspace-panel" id="creator-payouts"/);
});
