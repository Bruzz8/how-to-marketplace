const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  isValidRateRow,
  syncExchangeRates,
} = require('../src/lib/exchangeRates');

test('Frankfurter reference-rate rows require valid USD pairs, positive rates and ISO dates', () => {
  assert.equal(isValidRateRow({ base: 'USD', quote: 'KES', rate: 129.2, date: '2026-12-06' }), true);
  assert.equal(isValidRateRow({ base: 'EUR', quote: 'KES', rate: 129.2, date: '2026-12-06' }), false);
  assert.equal(isValidRateRow({ base: 'USD', quote: 'USD', rate: 1, date: '2026-12-06' }), false);
  assert.equal(isValidRateRow({ base: 'USD', quote: 'KES', rate: 0, date: '2026-12-06' }), false);
  assert.equal(isValidRateRow({ base: 'USD', quote: 'BAD!', rate: 1, date: '2026-12-06' }), false);
  assert.equal(isValidRateRow({ base: 'USD', quote: 'KES', rate: 1, date: '2026-13-40' }), false);
});

test('exchange-rate sync stores supported rows with source, value date and provider audit metadata', async () => {
  let sql;
  let payload;
  const database = {
    async query(query, values) {
      sql = query;
      payload = JSON.parse(values[0]);
      return { rowCount: 1 };
    },
  };
  const fetchImpl = async (url, options) => {
    assert.match(url, /base=USD/);
    assert.match(url, /expand=providers/);
    assert.equal(options.headers.accept, 'application/json');
    return {
      ok: true,
      async json() {
        return [
          { base: 'USD', quote: 'KES', rate: 129.2, date: '2026-12-05', providers: [{ key: 'central-bank', date: '2026-12-05', rate: 129.2 }] },
          { base: 'USD', quote: 'EUR', rate: 0.92, date: '2026-12-05', providers: [] },
          { base: 'EUR', quote: 'USD', rate: 1.08, date: '2026-12-05' },
          { base: 'USD', quote: 'BAD!', rate: 1, date: '2026-12-05' },
        ];
      },
    };
  };
  const result = await syncExchangeRates({ database, fetchImpl });
  assert.equal(result.receivedRows, 4);
  assert.equal(result.validRows, 2);
  assert.equal(result.storedRows, 1);
  assert.equal(result.latestRateDate, '2026-12-05');
  assert.equal(payload.length, 2);
  assert.deepEqual(payload[0].providers[0].key, 'central-bank');
  assert.match(sql, /Frankfurter v2 blended/);
  assert.match(sql, /ON CONFLICT \(base_currency, quote_currency, effective_at\)/);
  assert.match(sql, /source_metadata/);
  assert.match(sql, /c\.is_active = TRUE/);
});

test('exchange-rate sync classifies temporary provider failures for retry', async () => {
  const database = { async query() { throw new Error('Should not write rates'); } };
  await assert.rejects(
    syncExchangeRates({
      database,
      fetchImpl: async () => ({ ok: false, status: 503 }),
    }),
    error => error.status === 503 && error.retryable === true
  );
});

test('exchange-rate sync rejects empty or malformed provider payloads without writes', async () => {
  let writes = 0;
  const database = { async query() { writes += 1; return { rowCount: 0 }; } };
  await assert.rejects(syncExchangeRates({
    database,
    fetchImpl: async () => ({ ok: true, async json() { return [{ base: 'EUR', quote: 'USD', rate: 1.1, date: '2026-12-05' }]; } }),
  }), /no usable USD reference rates/);
  assert.equal(writes, 0);
});


test('exchange-rate worker performs an initial sync, schedules refreshes and stops cleanly', async () => {
  const { startExchangeRateWorker } = require('../src/lib/exchangeRates');
  let writes = 0;
  let errors = 0;
  const worker = startExchangeRateWorker({
    database: { async query() { writes += 1; return { rowCount: 1 }; } },
    fetchImpl: async () => ({
      ok: true,
      async json() {
        return [{ base: 'USD', quote: 'KES', rate: 129.2, date: '2026-12-05', providers: [] }];
      },
    }),
    intervalMs: 60_000,
    logger: { info() {}, error() { errors += 1; } },
  });

  await new Promise(resolve => setImmediate(resolve));
  assert.equal(writes, 1);
  assert.equal(errors, 0);
  worker.stop();
  assert.equal(await worker.run(), null);
});
