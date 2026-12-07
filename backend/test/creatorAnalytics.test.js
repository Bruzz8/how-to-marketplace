const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('creator analytics are scoped to the authenticated creator and keep money currency-separated', () => {
  const routes = fs.readFileSync(path.join(__dirname, '../src/routes/creators.js'), 'utf8');
  const dashboard = fs.readFileSync(path.join(__dirname, '../../frontend/src/pages/CreatorDashboard.jsx'), 'utf8');
  const translations = fs.readFileSync(path.join(__dirname, '../../frontend/src/lib/i18n.js'), 'utf8');
  const start = routes.indexOf("router.get('/dashboard'");
  const end = routes.indexOf('\n});', start) + 4;
  const route = routes.slice(start, end);
  assert.match(route, /authenticate, requireRole\('creator'\)/);
  assert.match(route, /WHERE user_id = \$1/);
  assert.match(route, /oi\.creator_id_snapshot = \$1/);
  assert.match(route, /WHERE creator_id = \$1/);
  assert.match(route, /GROUP BY oi\.currency_code/);
  assert.match(route, /productSales/);
  assert.match(route, /dailySales/);
  assert.match(route, /balances/);
  assert.match(dashboard, /t\('creatorDashboard\.salesPerformance'\)/);
  assert.match(dashboard, /t\('creatorDashboard\.salesByTutorial'\)/);
  assert.match(dashboard, /t\('creatorDashboard\.dailyPaidSales'\)/);
  assert.match(dashboard, /t\('creatorDashboard\.earningsByCurrency'\)/);
  assert.match(dashboard, /t\('creatorDash\.currencyTotalsNote'\)/);

  assert.match(translations, /'creatorDashboard\.salesPerformance':\s*"SALES PERFORMANCE"/);
  assert.match(translations, /'creatorDashboard\.salesPerformance':\s*"UTENDAJI WA MAUZO"/);
  assert.match(translations, /never combined into misleading cross-currency figures/);

  for (const key of [
    'creatorDashboard.salesPerformance',
    'creatorDashboard.salesByTutorial',
    'creatorDashboard.dailyPaidSales',
    'creatorDashboard.earningsByCurrency',
    'creatorDash.currencyTotalsNote'
  ]) {
    assert.match(translations, new RegExp(key.replace(/\./g, '\\.')));
  }
});
