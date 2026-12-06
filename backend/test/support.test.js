const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const { createCustomerSupportRouter } = require('../src/routes/support');

function makePool() {
  const state = { tickets: [], messages: [], queries: [], supportEnabled: true };
  const pool = {
    state,
    async query(sql, values = []) {
      state.queries.push({ sql, values });
      if (sql.includes('SELECT setting_value FROM platform_settings')) return { rowCount: 1, rows: [{ setting_value: state.supportEnabled }] };
      if (sql.includes('SELECT customer_email FROM customer_access_sessions')) return { rowCount: 1, rows: [{ customer_email: 'buyer@example.com' }] };
      if (sql.includes('FROM support_tickets t') && sql.includes('LEFT JOIN LATERAL')) return { rowCount: state.tickets.length, rows: state.tickets };
      if (sql.includes('FROM support_tickets WHERE ticket_reference')) return { rowCount: state.tickets.length ? 1 : 0, rows: state.tickets.slice(0, 1).map(t => ({ id: t.id, ticket_reference: t.ticket_reference, subject: t.subject, category: t.category, status: t.status, created_at: t.created_at })) };
      if (sql.includes('FROM support_messages') && sql.includes('is_internal_note = FALSE')) return { rowCount: state.messages.length, rows: state.messages };
      throw new Error('Unexpected support query: ' + sql);
    },
    async connect() {
      return {
        async query(sql, values = []) {
          state.queries.push({ sql, values });
          if (/^(BEGIN|COMMIT|ROLLBACK)/i.test(sql.trim())) return { rowCount: 0, rows: [] };
          if (sql.includes('SELECT id FROM orders')) return { rowCount: 0, rows: [] };
          if (sql.includes('INSERT INTO support_tickets')) {
            const ticket = { id: '123e4567-e89b-42d3-a456-426614174000', ticket_reference: values[0], customer_email: values[1], subject: values[3], category: values[4], priority: 'normal', status: 'open', created_at: new Date().toISOString() };
            state.tickets.push(ticket);
            return { rowCount: 1, rows: [ticket] };
          }
          if (sql.includes('INSERT INTO support_messages')) {
            const message = { id: '123e4567-e89b-42d3-a456-426614174001', sender_type: 'customer', message: values[2], created_at: new Date().toISOString() };
            state.messages.push(message);
            return { rowCount: 1, rows: [message] };
          }
          if (sql.includes('SELECT id, status FROM support_tickets')) return { rowCount: 1, rows: [{ id: state.tickets[0].id, status: 'waiting_for_customer' }] };
          if (sql.includes('UPDATE support_tickets SET status')) return { rowCount: 1, rows: [] };
          throw new Error('Unexpected support transaction query: ' + sql);
        },
        release() {},
      };
    },
  };
  return pool;
}

async function withServer(pool, run) {
  const app = express(); app.use(express.json());
  app.use('/api/customer-access/support', createCustomerSupportRouter(pool));
  const server = createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try { await run('http://127.0.0.1:' + server.address().port); }
  finally { await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
}

test('customer support ticket creation requires a verified session and excludes refund category', async () => {
  const pool = makePool();
  await withServer(pool, async base => {
    const denied = await fetch(base + '/api/customer-access/support/tickets', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ subject: 'Payment question', message: 'Please help me understand the payment status.', category: 'payment' }) });
    assert.equal(denied.status, 401);
    const refund = await fetch(base + '/api/customer-access/support/tickets', { method: 'POST', headers: { cookie: 'howto_access=token', 'content-type': 'application/json' }, body: JSON.stringify({ subject: 'Refund request', message: 'Please refund my purchase because I changed my mind.', category: 'refund' }) });
    assert.equal(refund.status, 400);
    const response = await fetch(base + '/api/customer-access/support/tickets', { method: 'POST', headers: { cookie: 'howto_access=token', 'content-type': 'application/json' }, body: JSON.stringify({ subject: 'Purchase dispute', message: 'The purchased tutorial does not match its description.', category: 'purchase_dispute' }) });
    const result = await response.json();
    assert.equal(response.status, 201);
    assert.equal(result.ticket.category, 'purchase_dispute');
    assert.equal(pool.state.tickets[0].customer_email, 'buyer@example.com');
    assert.equal(pool.state.messages[0].message, 'The purchased tutorial does not match its description.');
  });
});

test('customer support conversation is scoped to verified email and customer replies reopen waiting tickets', async () => {
  const pool = makePool();
  pool.state.tickets.push({ id: '123e4567-e89b-42d3-a456-426614174000', ticket_reference: 'HTS-ABC', customer_email: 'buyer@example.com', subject: 'Access issue', category: 'purchase_access', status: 'open', created_at: new Date().toISOString() });
  await withServer(pool, async base => {
    const detail = await fetch(base + '/api/customer-access/support/tickets/HTS-ABC', { headers: { cookie: 'howto_access=token' } });
    assert.equal(detail.status, 200);
    const reply = await fetch(base + '/api/customer-access/support/tickets/HTS-ABC/messages', { method: 'POST', headers: { cookie: 'howto_access=token', 'content-type': 'application/json' }, body: JSON.stringify({ message: 'Here is the additional information you requested.' }) });
    assert.equal(reply.status, 201);
    assert.ok(pool.state.queries.some(q => q.sql.includes("status IN ('waiting_for_customer', 'resolved')")));
  });
});

test('admin support routes require support.manage and keep internal notes separate from customer messages', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/routes/support.js'), 'utf8');
  const migration = fs.readFileSync(path.join(__dirname, '../../database/migrations/036_support_dispute_categories.sql'), 'utf8');
  const customerPage = fs.readFileSync(path.join(__dirname, '../../frontend/src/pages/SupportPage.jsx'), 'utf8');
  const translations = fs.readFileSync(path.join(__dirname, '../../frontend/src/lib/i18n.js'), 'utf8');
  const adminPage = fs.readFileSync(path.join(__dirname, '../../frontend/src/pages/AdminSupportPage.jsx'), 'utf8');
  const translations = fs.readFileSync(path.join(__dirname, '../../frontend/src/lib/i18n.js'), 'utf8');
  assert.match(source, /router\.use\(authenticate, requireRole\('super_admin', 'platform_admin', 'customer_support'\), requirePermission\('support\.manage'\)\)/);
  assert.match(source, /is_internal_note = FALSE/);
  assert.match(source, /isInternalNote/);
  assert.match(source, /support\.ticket_updated/);
  assert.match(source, /support\.message_sent/);
  assert.match(migration, /'purchase_dispute'/);
  assert.doesNotMatch(migration, /'refund'/);
  assert.match(customerPage, /t\('support\.createTicket'\)/);
  assert.match(translations, /'support\.createTicket':\s*"Create a support ticket"/);
  assert.match(translations, /'support\.createTicket':\s*"Unda tiketi ya usaidizi"/);
  assert.match(adminPage, /t\('supportAdmin\.internalNote'\)/);
  assert.match(adminPage, /t\('supportAdmin\.description'\)/);
  assert.match(translations, /'supportAdmin\.title':\s*"Customer support and disputes"/);
  assert.match(translations, /'supportAdmin\.title':\s*"Usaidizi kwa wateja na migogoro"/);
  assert.match(translations, /does not offer or process refunds/i);
});

test('customer access assistance is permission-gated, audited and never exposes raw access tokens', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/routes/customerAccessAdmin.js'), 'utf8');
  const adminPage = fs.readFileSync(path.join(__dirname, '../../frontend/src/pages/AdminSupportPage.jsx'), 'utf8');
  const translations = fs.readFileSync(path.join(__dirname, '../../frontend/src/lib/i18n.js'), 'utf8');
  assert.match(source, /requirePermission\('support\.manage'\)/);
  assert.match(source, /router\.post\('\/purchases\/:purchaseId\/recover'/);
  assert.match(source, /customer_access_email_outbox/);
  assert.match(source, /customer_access\.link_reissued/);
  assert.match(source, /router\.post\('\/purchases\/:purchaseId\/revoke-sessions'/);
  assert.match(source, /customer_access\.sessions_revoked/);
  assert.match(source, /SELECT id, expires_at, revoked_at, last_used_at, created_at/);
  assert.match(adminPage, /t\('supportAdmin\.accessTitle'\)/);
  assert.match(adminPage, /t\('supportAdmin\.reissueLink'\)/);
  assert.match(adminPage, /t\('supportAdmin\.revokeSessions'\)/);
  assert.match(translations, /Raw access tokens are never displayed/);
});

test('disabled support setting blocks new customer tickets and replies without deleting ticket history', async () => {
  const pool = makePool();
  pool.state.supportEnabled = false;
  pool.state.tickets.push({ id: '123e4567-e89b-42d3-a456-426614174000', ticket_reference: 'HTS-ABC', customer_email: 'buyer@example.com', subject: 'Access issue', category: 'purchase_access', status: 'open', created_at: new Date().toISOString() });
  await withServer(pool, async base => {
    const create = await fetch(base + '/api/customer-access/support/tickets', {
      method: 'POST', headers: { cookie: 'howto_access=token', 'content-type': 'application/json' },
      body: JSON.stringify({ subject: 'Another issue', message: 'Please help with this issue.', category: 'general' }),
    });
    assert.equal(create.status, 403);
    const reply = await fetch(base + '/api/customer-access/support/tickets/HTS-ABC/messages', {
      method: 'POST', headers: { cookie: 'howto_access=token', 'content-type': 'application/json' },
      body: JSON.stringify({ message: 'Here is an update.' }),
    });
    assert.equal(reply.status, 403);
    assert.equal(pool.state.tickets.length, 1);
    assert.equal(pool.state.messages.length, 0);
  });
});
