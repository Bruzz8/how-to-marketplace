const { test } = require('node:test');
const assert = require('node:assert/strict');
const { listSupportedLocales, isSupportedLocale } = require('../src/lib/supportedLocales');

test('supported locales are returned with native labels and direction metadata', async () => {
  let sql;
  const database = {
    async query(query) {
      sql = query;
      return { rowCount: 2, rows: [
        { locale_code: 'en', language_name: 'English', native_name: 'English', is_rtl: false },
        { locale_code: 'sw', language_name: 'Swahili', native_name: 'Kiswahili', is_rtl: false },
      ] };
    },
  };
  const locales = await listSupportedLocales(database);
  assert.equal(locales.length, 2);
  assert.equal(locales[1].native_name, 'Kiswahili');
  assert.match(sql, /WHERE is_active = TRUE/);
  assert.match(sql, /ORDER BY language_name, locale_code/);
});

test('product language validation only accepts active locale registry entries', async () => {
  const database = {
    async query(sql, values) {
      assert.match(sql, /FROM supported_locales/);
      assert.match(sql, /is_active = TRUE/);
      return { rowCount: values[0] === 'sw' ? 1 : 0, rows: [] };
    },
  };
  assert.equal(await isSupportedLocale(database, 'sw'), true);
  assert.equal(await isSupportedLocale(database, 'xx'), false);
  assert.equal(await isSupportedLocale(database, 'bad value'), false);
  assert.equal(await isSupportedLocale(database, ''), false);
});
