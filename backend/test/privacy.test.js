const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const { createPrivacyRouter, createPrivacyAdminRouter } = require('../src/routes/privacy');
const { requireRole, requirePermission } = require('../src/middleware/authenticate');

function makePool() {
  const state = { consentValues: [], requests: [], queries: [], requestRows: [] };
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
        const row = { id: '11111111-1111-4111-8111-111111111111', request_reference: values[0], user_id: values[1], requester_email: values[2], request_type: values[3], description: values[4], status: 'received', resolution_notes: null, received_at: new Date().toISOString(), due_at: null, completed_at: null };
        state.requestRows.push(row);
        return { rowCount: 1, rows: [row] };
      }
      if (sql.includes('FROM data_subject_requests') && !sql.includes('FOR UPDATE')) {
        let rows = state.requestRows;
        if (sql.includes('WHERE request_reference = $1')) {
          rows = rows.filter(row => row.request_reference === values[0] && row.requester_email.toLowerCase() === String(values[1] || '').toLowerCase());
        } else if (sql.includes('WHERE ($1 =')) {
          rows = values[0] ? rows.filter(row => row.status === values[0]) : rows;
        } else if (sql.includes('LOWER(requester_email)')) {
          const email = sql.includes('user_id = $1 OR') ? values[1] : values[0];
          rows = rows.filter(row => row.requester_email.toLowerCase() === String(email || '').toLowerCase());
        }
        return { rowCount: rows.length, rows };
      }
      throw new Error('Unexpected privacy query: ' + sql);
    },
    async connect() {
      return {
        async query(sql, values = []) {
          state.queries.push({ sql, values });
          if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rowCount: 0, rows: [] };
          if (sql.includes('SELECT id, request_reference, status FROM data_subject_requests')) {
            const row = state.requestRows.find(item => item.id === values[0]);
            return { rowCount: row ? 1 : 0, rows: row ? [row] : [] };
          }
          if (sql.includes('UPDATE data_subject_requests')) {
            const row = state.requestRows.find(item => item.id === values[0]);
            if (!row) return { rowCount: 0, rows: [] };
            row.status = values[1]; row.assigned_to = values[2]; row.resolution_notes = values[3] || row.resolution_notes;
            row.completed_at = values[1] === 'completed' ? new Date().toISOString() : null;
            return { rowCount: 1, rows: [row] };
          }
          if (sql.includes('INSERT INTO audit_logs')) return { rowCount: 1, rows: [] };
          throw new Error('Unexpected privacy transaction query: ' + sql);
        },
        release() {},
      };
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


async function withAdminServer(pool, permissions, run) {
  const app = express();
  app.use(express.json());
  app.use('/api/admin/privacy', createPrivacyAdminRouter(pool, {
    authenticateMiddleware: (req, res, next) => { req.user = { id: 'admin-1', roles: ['platform_admin'], permissions }; next(); },
    requireRoleMiddleware: requireRole,
    requirePermissionMiddleware: requirePermission,
  }));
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
    const history = await fetch(base + '/api/customer-access/privacy/requests', { headers: { cookie: 'howto_access=verified-session' } });
    assert.equal(history.status, 200);
    assert.equal((await history.json()).requests[0].request_reference, result.request.request_reference);
    const detail = await fetch(base + '/api/customer-access/privacy/requests/' + result.request.request_reference, { headers: { cookie: 'howto_access=verified-session' } });
    assert.equal(detail.status, 200);
    assert.equal((await detail.json()).request.status, 'received');
    const requesterQueries = pool.state.queries.filter(query => query.sql.includes('FROM data_subject_requests'));
    assert.ok(requesterQueries.length >= 2);
    assert.ok(requesterQueries.every(query => !query.sql.includes('resolution_notes')), 'internal review notes must not be exposed to requesters');
    const unknown = await fetch(base + '/api/customer-access/privacy/requests/HTP-BBBBBBBBBBBBBBBBBBBBBBBB', { headers: { cookie: 'howto_access=verified-session' } });
    assert.equal(unknown.status, 404);
    const denied = await fetch(base + '/api/customer-access/privacy/requests/' + result.request.request_reference);
    assert.equal(denied.status, 401);
  });
});

test('privacy request administration requires permission and records audited status transitions', async () => {
  const pool = makePool();
  pool.state.requestRows.push({
    id: '11111111-1111-4111-8111-111111111111',
    request_reference: 'HTP-AAAAAAAAAAAAAAAAAAAAAAAA',
    requester_email: 'verified@example.com',
    request_type: 'deletion',
    description: 'Delete personal data after checking retention obligations.',
    status: 'received',
    resolution_notes: null,
    received_at: new Date().toISOString(),
    due_at: null,
    completed_at: null,
  });
  await withAdminServer(pool, [], async base => {
    const denied = await fetch(base + '/api/admin/privacy/requests');
    assert.equal(denied.status, 403);
  });
  await withAdminServer(pool, ['privacy.manage'], async base => {
    const queue = await fetch(base + '/api/admin/privacy/requests');
    assert.equal(queue.status, 200);
    assert.equal((await queue.json()).requests.length, 1);
    const invalid = await fetch(base + '/api/admin/privacy/requests/11111111-1111-4111-8111-111111111111', {
      method: 'PATCH', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'completed' }),
    });
    assert.equal(invalid.status, 400);
    const updated = await fetch(base + '/api/admin/privacy/requests/11111111-1111-4111-8111-111111111111', {
      method: 'PATCH', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'completed', resolutionNotes: 'Verified identity and delivered the requested data export securely.' }),
    });
    assert.equal(updated.status, 200);
    assert.equal((await updated.json()).request.status, 'completed');
    assert.ok(pool.state.queries.some(query => query.sql.includes('INSERT INTO audit_logs')));
    const replay = await fetch(base + '/api/admin/privacy/requests/11111111-1111-4111-8111-111111111111', {
      method: 'PATCH', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'in_progress', resolutionNotes: 'Trying to reopen a closed request.' }),
    });
    assert.equal(replay.status, 409);
  });
});

test('privacy API uses explicit consent categories and supports withdrawal as a new false record', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/routes/privacy.js'), 'utf8');
  assert.match(source, /CONSENT_TYPES = new Set\(\['marketing_email', 'marketing_sms', 'analytics', 'personalization', 'optional_cookies'\]\)/);
  assert.match(source, /typeof req.body\?\.isGranted !== 'boolean'/);
  assert.match(source, /INSERT INTO privacy_consents/);
  assert.match(source, /INSERT INTO data_subject_requests/);
  assert.match(source, /router\.get\('\/requests'/);
  assert.match(source, /router\.get\('\/requests\/:reference'/);
  assert.match(source, /privacy\.request_status_changed/);
  const requesterRoutes = source.slice(0, source.indexOf('function createPrivacyAdminRouter'));
  assert.doesNotMatch(requesterRoutes, /resolution_notes/, 'internal review notes must never be selected by requester endpoints');
  const adminPage = fs.readFileSync(path.join(__dirname, '../../frontend/src/pages/AdminPrivacyRequestsPage.jsx'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '../../frontend/src/App.jsx'), 'utf8');
  const dashboard = fs.readFileSync(path.join(__dirname, '../../frontend/src/pages/AdminDashboard.jsx'), 'utf8');
  assert.match(adminPage, /api\/admin\/privacy\/requests/);
  assert.match(app, /path="\/admin\/privacy"/);
  assert.match(dashboard, /privacy\.manage/);
});

test('privacy administration permission is limited to platform administrators', () => {
  const migration = fs.readFileSync(path.join(__dirname, '../../database/migrations/046_privacy_request_management.sql'), 'utf8');
  assert.match(migration, /VALUES \('privacy\.manage'/);
  assert.match(migration, /r\.code IN \('super_admin', 'platform_admin'\)/);
  const source = fs.readFileSync(path.join(__dirname, '../src/routes/privacy.js'), 'utf8');
  assert.match(source, /requireRoleMiddleware\('super_admin', 'platform_admin'\)/);
  assert.match(source, /requirePermissionMiddleware\('privacy\.manage'\)/);
  assert.match(source, /privacy\.request_status_changed/);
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
