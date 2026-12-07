const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('platform analytics requires the platform analytics permission and queries real database aggregates', () => {
  const admin = fs.readFileSync(path.join(__dirname, '../src/routes/admin.js'), 'utf8');
  const page = fs.readFileSync(path.join(__dirname, '../../frontend/src/pages/AdminAnalyticsPage.jsx'), 'utf8');
  const translations = fs.readFileSync(path.join(__dirname, '../../frontend/src/lib/i18n.js'), 'utf8');
  const start = admin.indexOf("router.get('/analytics/platform'");
  const end = admin.indexOf('\n});', start) + 4;
  const route = admin.slice(start, end);
  assert.match(route, /requirePermission\('analytics\.platform\.read'\)/);
  assert.match(route, /FROM orders/);
  assert.match(route, /FROM order_items oi JOIN orders o/);
  assert.match(route, /FROM payments p JOIN orders o/);
  assert.match(route, /FROM purchases WHERE entitlement_status = 'active'/);
  assert.match(route, /GROUP BY currency_code/);
  assert.match(route, /COUNT\(DISTINCT o\.id\)/);
  assert.match(route, /generate_series/);
  assert.match(route, /\[7, 30, 90, 365\]/);
  assert.match(route, /never added across currencies/i);
  for (const key of ['analytics.title', 'analytics.salesByCurrency', 'analytics.dailyPaidOrders', 'analytics.topProducts', 'analytics.paymentHealth']) {
    assert.ok(page.includes(`t('${key}')`), `Analytics page must render ${key} through the locale dictionary.`);
    assert.ok(translations.includes(`'${key}':`), `Locale dictionaries must define ${key}.`);
  }
  assert.match(translations, /'analytics\.title':\s*"Platform analytics"/);
  assert.match(translations, /'analytics\.title':\s*"Takwimu za jukwaa"/);
});
