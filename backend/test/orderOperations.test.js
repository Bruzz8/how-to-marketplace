const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('order operations are permission-gated, paginated and read-only', () => {
  const route = fs.readFileSync(path.join(__dirname, '../src/routes/orderOperations.js'), 'utf8');
  const page = fs.readFileSync(path.join(__dirname, '../../frontend/src/pages/AdminOrderOperationsPage.jsx'), 'utf8');
  const translations = fs.readFileSync(path.join(__dirname, '../../frontend/src/lib/i18n.js'), 'utf8');
  assert.match(route, /router\.use\(authenticate, requireRole\(\.\.\.ADMIN_ROLES\), requirePermission\('orders\.read'\)\)/);
  assert.match(route, /COUNT\(\*\) OVER\(\)::int AS total_count/);
  assert.match(route, /LIMIT \$3 OFFSET \$4/);
  assert.match(route, /purchase_policy_acknowledged_at/);
  assert.match(route, /payment_webhook_events/);
  assert.match(route, /FROM purchases pu JOIN order_items oi/);
  assert.doesNotMatch(route, /router\.(post|patch|put|delete)\(/);
  assert.match(page, /t\('orderOps\.title'\)/);
  assert.match(page, /t\('orderOps\.webhookEvents'\)/);
  assert.match(page, /t\('orderOps\.purchaseAccess'\)/);
  assert.match(translations, /'orderOps\.title':\s*"Order and payment operations"/);
  assert.match(translations, /'orderOps\.title':\s*"Uendeshaji wa oda na malipo"/);
});
