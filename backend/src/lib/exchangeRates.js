const DEFAULT_FRANKFURTER_URL = 'https://api.frankfurter.dev/v2/rates';
const DEFAULT_SYNC_INTERVAL_MS = 6 * 60 * 60 * 1000;
const MAX_RATE_ROWS = 500;

function isValidRateRow(row) {
  if (!row || row.base !== 'USD' || typeof row.quote !== 'string' ||
      !/^[A-Z]{3}$/.test(row.quote) || row.quote === 'USD') return false;
  if (typeof row.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(row.date) ||
      !Number.isFinite(Date.parse(row.date + 'T00:00:00.000Z'))) return false;
  const rate = Number(row.rate);
  return Number.isFinite(rate) && rate > 0 && rate < 1e12;
}

async function syncExchangeRates({
  database,
  fetchImpl = global.fetch,
  apiUrl = process.env.FRANKFURTER_API_URL || DEFAULT_FRANKFURTER_URL,
  timeoutMs = 20000,
} = {}) {
  if (!database || typeof database.query !== 'function') throw new Error('Exchange-rate database is required.');
  if (typeof fetchImpl !== 'function') throw new Error('A fetch implementation is required.');

  const url = new URL(apiUrl);
  url.searchParams.set('base', 'USD');
  url.searchParams.set('expand', 'providers');

  const response = await fetchImpl(url.toString(), {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    const error = new Error('Frankfurter returned HTTP ' + response.status + '.');
    error.status = response.status;
    error.retryable = response.status === 408 || response.status === 429 || response.status >= 500;
    throw error;
  }

  const rows = await response.json();
  if (!Array.isArray(rows) || rows.length > MAX_RATE_ROWS) {
    throw new Error('Frankfurter returned an invalid exchange-rate payload.');
  }

  const validRows = rows.filter(isValidRateRow).map(row => ({
    quote: row.quote,
    rate: String(row.rate),
    rateDate: row.date,
    providers: Array.isArray(row.providers) ? row.providers : [],
  }));
  if (!validRows.length) throw new Error('Frankfurter returned no usable USD reference rates.');

  const result = await database.query(
    `INSERT INTO exchange_rates (
       base_currency, quote_currency, exchange_rate, source,
       effective_at, fetched_at, source_metadata
     )
     SELECT
       'USD',
       rate_row.quote,
       rate_row.rate::numeric(24, 12),
       'Frankfurter v2 blended',
       rate_row.rate_date::date::timestamp AT TIME ZONE 'UTC',
       NOW(),
       jsonb_build_object(
         'api', 'Frankfurter v2',
         'method', 'blended reference rate',
         'providers', COALESCE(rate_row.providers, '[]'::jsonb)
       )
     FROM jsonb_to_recordset($1::jsonb) AS rate_row(
       quote text, rate text, rate_date text, providers jsonb
     )
     INNER JOIN currencies c
       ON c.currency_code = rate_row.quote AND c.is_active = TRUE
     ON CONFLICT (base_currency, quote_currency, effective_at)
     DO UPDATE SET
       exchange_rate = EXCLUDED.exchange_rate,
       source = EXCLUDED.source,
       fetched_at = NOW(),
       source_metadata = EXCLUDED.source_metadata`,
    [JSON.stringify(validRows)]
  );

  return {
    receivedRows: rows.length,
    validRows: validRows.length,
    storedRows: result.rowCount,
    latestRateDate: validRows.reduce((latest, row) => row.rateDate > latest ? row.rateDate : latest, ''),
    source: 'Frankfurter v2 blended',
  };
}

function startExchangeRateWorker({
  database,
  fetchImpl = global.fetch,
  intervalMs = DEFAULT_SYNC_INTERVAL_MS,
  apiUrl,
  logger = console,
} = {}) {
  let stopped = false;
  let running = false;

  const run = async () => {
    if (stopped || running) return null;
    running = true;
    try {
      const result = await syncExchangeRates({ database, fetchImpl, apiUrl });
      logger.info?.('[exchange-rates] Reference rates synchronized', result);
      return result;
    } catch (error) {
      logger.error?.('[exchange-rates] Synchronization failed:', error.message);
      return null;
    } finally {
      running = false;
    }
  };

  void run();
  const timer = setInterval(() => { void run(); }, intervalMs);
  timer.unref?.();

  return {
    run,
    stop() {
      stopped = true;
      clearInterval(timer);
    },
  };
}

module.exports = {
  DEFAULT_FRANKFURTER_URL,
  DEFAULT_SYNC_INTERVAL_MS,
  isValidRateRow,
  syncExchangeRates,
  startExchangeRateWorker,
};
