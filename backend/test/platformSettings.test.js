const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const admin = fs.readFileSync(path.join(__dirname, '../src/routes/admin.js'), 'utf8');
const migration = fs.readFileSync(path.join(__dirname, '../../database/migrations/039_platform_settings.sql'), 'utf8');
const page = fs.readFileSync(path.join(__dirname, '../../frontend/src/pages/AdminSettingsPage.jsx'), 'utf8');
const translations = fs.readFileSync(path.join(__dirname, '../../frontend/src/lib/i18n.js'), 'utf8');
const dashboard = fs.readFileSync(path.join(__dirname, '../../frontend/src/pages/AdminDashboard.jsx'), 'utf8');
const app = fs.readFileSync(path.join(__dirname, '../../frontend/src/App.jsx'), 'utf8');
const creatorsRoute = fs.readFileSync(path.join(__dirname, '../src/routes/creators.js'), 'utf8');
const supportRoute = fs.readFileSync(path.join(__dirname, '../src/routes/support.js'), 'utf8');

test('operational settings are permission-gated and restricted to an explicit allow-list', () => {
  assert.match(admin, /router\.get\('\/settings', requirePermission\('platform\.settings\.manage'\)/);
  assert.match(admin, /router\.patch\('\/settings\/:settingKey', requirePermission\('platform\.settings\.manage'\)/);
  assert.match(admin, /creator_applications_enabled: value => typeof value === 'boolean'/);
  assert.match(admin, /product_requests_enabled: value => typeof value === 'boolean'/);
  assert.match(admin, /support_tickets_enabled: value => typeof value === 'boolean'/);
  assert.match(admin, /storefront_announcement: value => typeof value === 'string' && value.length <= 300/);
  assert.match(admin, /reason\.length < 5 \|\| reason\.length > 1000/);
});

test('setting changes are transactional and audited without putting a string key into the UUID entity column', () => {
  const route = admin.slice(admin.indexOf("router.patch('/settings/:settingKey'"));
  assert.match(route, /await client\.query\('BEGIN'\)/);
  assert.match(route, /UPDATE platform_settings SET setting_value = \$2::jsonb, updated_by = \$3, updated_at = NOW\(\)/);
  assert.match(route, /platform\.setting_updated/);
  assert.match(route, /'platform_setting', NULL, \$2, \$3::jsonb/);
  assert.match(route, /JSON\.stringify\(\{ settingKey, value \}\)/);
  assert.match(route, /await client\.query\('COMMIT'\)/);
  assert.match(route, /await client\.query\('ROLLBACK'\)/);
});

test('settings migration seeds only the four supported operational controls', () => {
  for (const key of ['creator_applications_enabled', 'product_requests_enabled', 'support_tickets_enabled', 'storefront_announcement']) assert.ok(migration.includes("'" + key + "'"));
  assert.match(migration, /ON CONFLICT \(setting_key\) DO NOTHING/);
});

test('admin settings UI shows audited operational controls and read-only provider readiness', () => {
  assert.match(page, /\/api\/admin\/settings/);
  assert.match(page, /t\('settings\.reasonLabel'\)/);
  assert.match(page, /t\('settings\.runtimeTitle'\)/);
  assert.match(page, /t\('settings\.secretNotice'\)/);
  assert.match(translations, /'settings\.runtimeTitle':\s*"Runtime and provider readiness"/);
  assert.match(translations, /'settings\.runtimeTitle':\s*"Hali ya mfumo na utayari wa watoa huduma"/);
  assert.match(translations, /'settings\.paystackCheckout':\s*"Paystack checkout credentials"/);
  assert.match(translations, /'settings\.livePayoutTransfers':\s*"Live payout transfers"/);
  assert.match(page, /Reason for this change/);
  assert.match(page, /Save ' \+ item\.title\.toLowerCase\(\)/);
  assert.match(page, /Runtime and provider readiness/);
  assert.match(page, /Secret keys are never displayed or editable/);
  assert.match(page, /Paystack checkout credentials/);
  assert.match(page, /Live payout transfers/);
  assert.match(dashboard, /\/admin\/settings/);
  assert.match(app, /\/admin\/settings/);
});

test('creator applications and customer support controls are enforced by backend routes', () => {
  assert.match(creatorsRoute, /creator_applications_enabled/);
  assert.match(creatorsRoute, /New creator applications are temporarily closed/);
  assert.match(supportRoute, /support_tickets_enabled/g);
  assert.match(supportRoute, /New support tickets are temporarily disabled/);
  assert.match(supportRoute, /Customer replies are temporarily disabled/);
});

test('public storefront announcement is rendered from the public configuration API', () => {
  const component = fs.readFileSync(path.join(__dirname, '../../frontend/src/components/PlatformAnnouncement.jsx'), 'utf8');
  const publicRoute = fs.readFileSync(path.join(__dirname, '../src/routes/platformConfig.js'), 'utf8');
  assert.match(component, /\/api\/platform\/config/);
  assert.match(component, /storefront_announcement/);
  assert.match(publicRoute, /'storefront_announcement'/);
  assert.match(publicRoute, /WHERE is_public = TRUE/);
});
