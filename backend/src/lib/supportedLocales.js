const LOCALE_CODE_PATTERN = /^[a-z]{2,3}(?:-[a-z0-9]{2,8})?$/i;

async function listSupportedLocales(database) {
  const result = await database.query(
    `SELECT locale_code, language_name, native_name, is_rtl
     FROM supported_locales
     WHERE is_active = TRUE
     ORDER BY language_name, locale_code`
  );
  return result.rows;
}

async function isSupportedLocale(database, localeCode) {
  if (typeof localeCode !== 'string' || !LOCALE_CODE_PATTERN.test(localeCode)) return false;
  const result = await database.query(
    'SELECT 1 FROM supported_locales WHERE locale_code = $1 AND is_active = TRUE LIMIT 1',
    [localeCode]
  );
  return result.rowCount > 0;
}

module.exports = { LOCALE_CODE_PATTERN, listSupportedLocales, isSupportedLocale };
