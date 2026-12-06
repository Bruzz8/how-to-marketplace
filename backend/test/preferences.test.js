const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const express = require('express');
const { createPreferencesRouter, isValidTimezone } = require('../src/routes/preferences');

const USER_ID = '123e4567-e89b-42d3-a456-426614174000';

async function withServer(database, run) {
  const app = express();
  app.use(express.json());
  app.use('/api/preferences', createPreferencesRouter(database, (req, res, next) => {
    req.user = { id: USER_ID, preferredLanguage: 'en', timezone: 'Africa/Nairobi' };
    next();
  }));
  const server = createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try { await run('http://127.0.0.1:' + server.address().port); }
  finally { await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
}

test('preference read returns authenticated account locale and time zone', async () => {
  const responseDb = { async query() { throw new Error('GET should not query the database'); } };
  await withServer(responseDb, async base => {
    const response = await fetch(base + '/api/preferences');
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.deepEqual(data.preferences, { preferredLanguage: 'en', timezone: 'Africa/Nairobi' });
  });
});

test('preference update accepts active language locales and valid IANA time zones', async () => {
  let query;
  let values;
  const database = {
    async query(sql, params) {
      query = sql; values = params;
      return { rowCount: 1, rows: [{ preferred_language: 'sw', timezone: 'Africa/Nairobi' }] };
    },
  };
  await withServer(database, async base => {
    const response = await fetch(base + '/api/preferences', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ preferredLanguage: 'sw', timezone: 'Africa/Nairobi' }),
    });
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.deepEqual(data.preferences, { preferredLanguage: 'sw', timezone: 'Africa/Nairobi' });
    assert.deepEqual(values, [USER_ID, 'sw', 'Africa/Nairobi']);
    assert.match(query, /FROM supported_locales l/);
    assert.match(query, /l\.is_active = TRUE/);
    assert.match(query, /u\.id = \$1/);
  });
});

test('time-zone preference can be updated independently without changing the saved language', async () => {
  let values;
  const database = {
    async query(sql, params) {
      values = params;
      return { rowCount: 1, rows: [{ preferred_language: 'en', timezone: 'America/New_York' }] };
    },
  };
  await withServer(database, async base => {
    const response = await fetch(base + '/api/preferences', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ timezone: 'America/New_York' }),
    });
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.deepEqual(data.preferences, { preferredLanguage: 'en', timezone: 'America/New_York' });
    assert.deepEqual(values, [USER_ID, 'en', 'America/New_York']);
  });
});

test('unsupported language and invalid time zone are rejected before database writes', async () => {
  let writes = 0;
  const database = { async query(sql, params) { const rowCount = params[1] === 'sw' ? 1 : 0; writes += rowCount; return { rowCount, rows: rowCount ? [{ preferred_language: 'sw', timezone: params[2] }] : [] }; } };
  await withServer(database, async base => {
    const unsupported = await fetch(base + '/api/preferences', {
      method: 'PATCH', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ preferredLanguage: 'xx', timezone: 'Africa/Nairobi' }),
    });
    assert.equal(unsupported.status, 422);
    const invalidZone = await fetch(base + '/api/preferences', {
      method: 'PATCH', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ preferredLanguage: 'sw', timezone: 'Mars/Olympus' }),
    });
    assert.equal(invalidZone.status, 422);
    assert.equal(writes, 0);
  });
});

test('time zone validation accepts IANA zones and rejects invalid identifiers', () => {
  assert.equal(isValidTimezone('Africa/Nairobi'), true);
  assert.equal(isValidTimezone('America/New_York'), true);
  assert.equal(isValidTimezone('Mars/Olympus'), false);
  assert.equal(isValidTimezone('x'.repeat(81)), false);
  assert.equal(isValidTimezone(null), true);
});

test('internationalization migration seeds supported content locales and persists user preferences', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const migration = fs.readFileSync(path.join(__dirname, '../../database/migrations/042_user_language_preferences.sql'), 'utf8');
  assert.match(migration, /\('en', 'English', 'English'/);
  assert.match(migration, /\('sw', 'Swahili', 'Kiswahili'/);
  assert.match(migration, /\('ar', 'Arabic', 'العربية', TRUE/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS preferred_language/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS timezone/);
});


test('time-zone preference control persists locally and localizes creator payout timestamps', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const context = fs.readFileSync(path.join(__dirname, '../../frontend/src/lib/LanguageContext.jsx'), 'utf8');
  const privacyPage = fs.readFileSync(path.join(__dirname, '../../frontend/src/pages/PrivacyControlsPage.jsx'), 'utf8');
  const creatorDashboard = fs.readFileSync(path.join(__dirname, '../../frontend/src/pages/CreatorDashboard.jsx'), 'utf8');
  assert.match(context, /TimezoneSwitcher/);
  assert.match(context, /localStorage\.setItem\('howto\.timezone'/);
  assert.match(context, /JSON\.stringify\(\{ timezone: nextTimezone \}\)/);
  assert.match(privacyPage, /<TimezoneSwitcher \/>/);
  assert.match(creatorDashboard, /toLocaleString\(locale, \{ timeZone: timezone \}\)/);
});
