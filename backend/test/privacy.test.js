const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const { createPrivacyRouter } = require('../src/routes/privacy');

function makePool() {
  const state = { consentValues: [], requests: [], queries: [] };
  return {
    state,
    async query(sql, values = []) {
      state.queries.push({ sql, values });
      if (sql.includes('SELECT customer_email FROM customer_access_sessions')) return { rowCount: 1, rows: [{ customer_email: 'verified@example.com' }] };
      if (sql.includes('INSERT INTO privacy_consents')) {
        state.consentValues.push(values);
        return { rowCount: 1, rows: [{ id: 'consent-1', consent_type: values[1], consent_version: values[2], is_granted: values[3], recorded_at: new Date().toISOString() }] };
      }
      if (sql.includes('SELECT DISTINCT ON (consent_type)')) return { rowCount: state.consentValues.length, rows: state.consentValues.map(v => ({ consent_type: v[1], is_granted: v[3], recorded_at: new Date().toISOString() })) };
      if (sql.includes('INSERT INTO data_subject_requests')) {
        state.requests.push(values);
        return { rowCount: 1, rows: [{ id: 'request-1', request_reference: values[0], request_type: values[3], status: 'received' }] };
      }
      throw new Error('Unexpected privacy query: ' + sql);
    },
  };
}

async function withServer(pool, run) {
  const app = express();
  app.use(express.json());
  app.use('/api/customer-access/privacy', createPrivacyRouter(pool, { customerSession: true }));
  const server = createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try { await run('http://127.0.0.1:' + server.address().port); }
  finally { await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
}

test('customer privacy consent reads and writes are bound to the verified access-session email', async () => {
  const pool = makePool();
  await withServer(pool, async base => {
    const denied = await fetch(base + '/api/customer-access/privacy/consents', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ consentType: 'marketing_email', isGranted: true, consentVersion: '1.0', collectionMethod: 'customer_settings' }) });
    assert.equal(denied.status, 401);
    const response = await fetch(base + '/api/customer-access/privacy/consents', {
      method: 'POST', headers: { cookie: 'howto_access=verified-session', 'content-type': 'application/json' },
      body: JSON.stringify({ consentType: 'marketing_email', isGranted: false, consentVersion: '1.0', collectionMethod: 'customer_settings' }),
    });
    assert.equal(response.status, 201);
    assert.equal(pool.state.consentValues[0][0], 'verified@example.com');
    assert.equal(pool.state.consentValues[0][3], false);
    const history = await fetch(base + '/api/customer-access/privacy/consents', { headers: { cookie: 'howto_access=verified-session' } });
    assert.equal(history.status, 200);
    assert.equal((await history.json()).consents[0].consent_type, 'marketing_email');
  });
});

test('privacy requests require a verified identity and are recorded for human verification', async () => {
  const pool = makePool();
  await withServer(pool, async base => {
    const response = await fetch(base + '/api/customer-access/privacy/requests', {
      method: 'POST', headers: { cookie: 'howto_access=verified-session', 'content-type': 'application/json' },
      body: JSON.stringify({ requestType: 'deletion', description: 'Please review my personal data deletion request.' }),
    });
    const result = await response.json();
    assert.equal(response.status, 201);
    assert.match(result.request.request_reference, /^HTP-/);
    assert.equal(pool.state.requests[0][2], 'verified@example.com');
  });
});

test('privacy API uses explicit consent categories and supports withdrawal as a new false record', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/routes/privacy.js'), 'utf8');
  assert.match(source, /CONSENT_TYPES = new Set\(\['marketing_email', 'marketing_sms', 'analytics', 'personalization', 'optional_cookies'\]\)/);
  assert.match(source, /typeof req.body\?\.isGranted !== 'boolean'/);
  assert.match(source, /INSERT INTO privacy_consents/);
  assert.match(source, /INSERT INTO data_subject_requests/);
});

test('cookie preferences default to optional-off and expose a privacy controls center', () => {
  const banner = fs.readFileSync(path.join(__dirname, '../../frontend/src/CookieConsentManager.jsx'), 'utf8');
  const page = fs.readFileSync(path.join(__dirname, '../../frontend/src/pages/PrivacyControlsPage.jsx'), 'utf8');
  const translations = fs.readFileSync(path.join(__dirname, '../../frontend/src/lib/i18n.js'), 'utf8');
  assert.match(banner, /analytics: false, personalization: false, optionalCookies: false/);
  assert.match(banner, /t\('cookie\.rejectOptional'\)/);
  assert.match(banner, /LanguageSwitcher/);
  assert.match(translations, /'cookie\.rejectOptional':\s*"Reject optional"/);
  assert.match(translations, /'cookie\.rejectOptional':\s*"Kataa vya hiari"/);
  assert.match(page, /t\('privacy\.saveChoices'\)/);
  assert.match(page, /t\('privacy\.submitRequest'\)/);
  assert.match(translations, /'privacy\.saveChoices':\s*"Save privacy choices"/);
  assert.match(translations, /'privacy\.saveChoices':\s*"Hifadhi chaguo za faragha"/);
  assert.match(page, /api\/customer-access\/privacy\/consents/);
});
