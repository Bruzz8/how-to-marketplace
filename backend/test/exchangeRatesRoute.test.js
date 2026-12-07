const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const express = require('express');
const { createExchangeRatesRouter } = require('../src/routes/exchangeRates');

async function withServer(database, run) {
  const app = express();
  app.use('/api/exchange-rates', createExchangeRatesRouter(database));
  const server = createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try { await run('http://127.0.0.1:' + server.address().port); }
  finally { await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
}

test('public exchange-rate endpoint returns an indicative cross-rate with source and freshness metadata', async () => {
  const fetchedAt = new Date().toISOString();
  const effectiveAt = '2026-12-05T00:00:00.000Z';
  const database = {
    async query(sql, values) {
      assert.match(sql, /DISTINCT ON \(er\.quote_currency\)/);
      assert.deepEqual(values[0], ['KES', 'EUR']);
      return { rowCount: 2, rows: [
        { quote_currency: 'KES', exchange_rate: '129.2', source: 'Frankfurter v2 blended', effective_at: effectiveAt, fetched_at: fetchedAt, source_metadata: { providers: [] } },
        { quote_currency: 'EUR', exchange_rate: '0.92', source: 'Frankfurter v2 blended', effective_at: effectiveAt, fetched_at: fetchedAt, source_metadata: { providers: [] } },
      ] };
    },
  };
  await withServer(database, async base => {
    const response = await fetch(base + '/api/exchange-rates?base=KES&quote=EUR');
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.success, true);
    assert.equal(Number(body.rate), 0.92 / 129.2);
    assert.equal(body.source, 'Frankfurter v2 blended');
    assert.equal(body.effectiveAt, effectiveAt);
    assert.equal(body.fetchedAt, fetchedAt);
    assert.equal(body.stale, false);
    assert.match(body.disclosure, /Checkout and the actual charge remain in the product price currency/);
  });
});

test('public exchange-rate endpoint validates codes and handles identity conversion without a database query', async () => {
  let queries = 0;
  const database = { async query() { queries += 1; return { rows: [] }; } };
  await withServer(database, async base => {
    const invalid = await fetch(base + '/api/exchange-rates?base=US%24&quote=KES');
    assert.equal(invalid.status, 400);
    const identity = await fetch(base + '/api/exchange-rates?base=KES&quote=KES');
    const body = await identity.json();
    assert.equal(identity.status, 200);
    assert.equal(body.rate, '1');
    assert.equal(body.source, 'identity');
    assert.equal(queries, 0);
  });
});

test('public exchange-rate endpoint does not fabricate a pair when reference rates are missing', async () => {
  const database = { async query() { return { rowCount: 0, rows: [] }; } };
  await withServer(database, async base => {
    const response = await fetch(base + '/api/exchange-rates?base=KES&quote=EUR');
    assert.equal(response.status, 404);
  });
});


test('public currency list exposes only active currency display metadata', async () => {
  const database = {
    async query(sql) {
      assert.match(sql, /WHERE is_active = TRUE/);
      return { rowCount: 1, rows: [{ currency_code: 'KES', currency_name: 'Kenyan Shilling', decimal_places: 2 }] };
    },
  };
  await withServer(database, async base => {
    const response = await fetch(base + '/api/exchange-rates/currencies');
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.deepEqual(body.currencies, [{ currency_code: 'KES', currency_name: 'Kenyan Shilling', decimal_places: 2 }]);
  });
});
