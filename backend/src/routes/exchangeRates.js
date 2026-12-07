const express = require('express');

const CURRENCY_CODE = /^[A-Z]{3}$/;
const STALE_AFTER_MS = 48 * 60 * 60 * 1000;

function createExchangeRatesRouter(database) {
  const router = express.Router();

  router.get('/currencies', async (req, res) => {
    try {
      const result = await database.query(
        `SELECT currency_code, currency_name, decimal_places
         FROM currencies
         WHERE is_active = TRUE
         ORDER BY currency_name, currency_code`
      );
      return res.json({ success: true, currencies: result.rows });
    } catch (error) {
      console.error('Public currency list lookup failed:', error.message);
      return res.status(503).json({ success: false, message: 'Supported currencies are temporarily unavailable.' });
    }
  });

  router.get('/', async (req, res) => {
    const base = typeof req.query.base === 'string' ? req.query.base.trim().toUpperCase() : 'USD';
    const quote = typeof req.query.quote === 'string' ? req.query.quote.trim().toUpperCase() : '';

    if (!CURRENCY_CODE.test(base) || !CURRENCY_CODE.test(quote)) {
      return res.status(400).json({ success: false, message: 'Provide valid three-letter base and quote currency codes.' });
    }
    if (base === quote) {
      return res.json({
        success: true,
        rate: '1',
        baseCurrency: base,
        quoteCurrency: quote,
        source: 'identity',
        effectiveAt: null,
        fetchedAt: null,
        stale: false,
        conversionType: 'indicative_reference_rate',
        disclosure: 'Reference conversion only. Your checkout total and charge remain in the product price currency.',
      });
    }

    try {
      const result = await database.query(
        `SELECT DISTINCT ON (er.quote_currency)
                er.quote_currency, er.exchange_rate::text AS exchange_rate,
                er.source, er.effective_at, er.fetched_at, er.source_metadata
         FROM exchange_rates er
         JOIN currencies c ON c.currency_code = er.quote_currency AND c.is_active = TRUE
         WHERE er.base_currency = 'USD'
           AND er.quote_currency = ANY($1::char(3)[])
         ORDER BY er.quote_currency, er.effective_at DESC, er.fetched_at DESC`,
        [[base, quote].filter(code => code !== 'USD')]
      );
      const byCurrency = new Map(result.rows.map(row => [String(row.quote_currency).trim(), row]));
      const baseRow = base === 'USD' ? null : byCurrency.get(base);
      const quoteRow = quote === 'USD' ? null : byCurrency.get(quote);
      if ((base !== 'USD' && !baseRow) || (quote !== 'USD' && !quoteRow)) {
        return res.status(404).json({ success: false, message: 'A current reference rate is not available for that currency pair.' });
      }

      const basePerUsd = baseRow ? Number(baseRow.exchange_rate) : 1;
      const quotePerUsd = quoteRow ? Number(quoteRow.exchange_rate) : 1;
      const rate = quotePerUsd / basePerUsd;
      if (!Number.isFinite(rate) || rate <= 0) {
        return res.status(503).json({ success: false, message: 'The stored reference rate is invalid.' });
      }

      const rows = [baseRow, quoteRow].filter(Boolean);
      const fetchedAt = rows.map(row => new Date(row.fetched_at).getTime()).reduce((a, b) => Math.min(a, b), Date.now());
      const effectiveAt = rows.map(row => new Date(row.effective_at).getTime()).reduce((a, b) => Math.min(a, b), Date.now());
      const source = [...new Set(rows.map(row => row.source))].join(' / ');
      const metadata = Object.fromEntries(rows.map(row => [String(row.quote_currency).trim(), row.source_metadata || {}]));
      return res.json({
        success: true,
        baseCurrency: base,
        quoteCurrency: quote,
        rate: String(rate),
        source,
        effectiveAt: new Date(effectiveAt).toISOString(),
        fetchedAt: new Date(fetchedAt).toISOString(),
        stale: Date.now() - fetchedAt > STALE_AFTER_MS,
        sourceMetadata: metadata,
        conversionType: 'indicative_reference_rate',
        disclosure: 'Indicative reference conversion only; rates may differ from payment-provider or card-network rates. Checkout and the actual charge remain in the product price currency.',
      });
    } catch (error) {
      console.error('Public exchange-rate lookup failed:', error.message);
      return res.status(503).json({ success: false, message: 'Exchange-rate information is temporarily unavailable.' });
    }
  });

  return router;
}

module.exports = { createExchangeRatesRouter };
