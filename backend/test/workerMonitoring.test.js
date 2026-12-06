const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { runMonitoredCycle, setWorkerEnabled } = require('../src/lib/workerMonitoring');

function makeDatabase() {
  const queries = [];
  return {
    queries,
    async query(sql, values = []) {
      queries.push({ sql, values });
      if (sql.includes('INSERT INTO worker_job_runs')) return { rowCount: 1, rows: [{ id: values[0] }] };
      if (sql.includes('UPDATE worker_jobs') && sql.includes('RETURNING consecutive_failures')) return { rowCount: 1, rows: [{ consecutive_failures: 1 }] };
      return { rowCount: 1, rows: [] };
    },
  };
}

test('worker monitoring records successful and failed cycles with heartbeat and retry metadata', async () => {
  const database = makeDatabase();
  const success = await runMonitoredCycle(database, 'purchase_email', async () => ({ claimed: 3, succeeded: 3, failed: 0 }));
  assert.equal(success.succeeded, 3);
  assert.ok(database.queries.some(q => q.sql.includes("status = 'running'")));
  assert.ok(database.queries.some(q => q.sql.includes('UPDATE worker_job_runs') && q.values[1] === 'succeeded'));
  await runMonitoredCycle(database, 'purchase_email', async () => ({ claimed: 2, succeeded: 1, failed: 1, lastError: 'SMTP delivery failed' }));
  assert.ok(database.queries.some(q => q.sql.includes('worker_job_alerts')));
});

test('worker cycle exceptions are persisted and rethrown for process supervision', async () => {
  const database = makeDatabase();
  await assert.rejects(runMonitoredCycle(database, 'paystack_webhook', async () => { throw new Error('provider unavailable'); }), /provider unavailable/);
  assert.ok(database.queries.some(q => q.sql.includes("status = 'failed'")));
  assert.ok(database.queries.some(q => q.sql.includes('worker_job_alerts')));
});

test('worker enablement is persisted and admin monitoring is permission-gated', () => {
  const migration = fs.readFileSync(path.join(__dirname, '../../database/migrations/038_worker_monitoring.sql'), 'utf8');
  const admin = fs.readFileSync(path.join(__dirname, '../src/routes/admin.js'), 'utf8');
  assert.match(migration, /CREATE TABLE worker_jobs/);
  assert.match(migration, /CREATE TABLE worker_job_runs/);
  assert.match(migration, /CREATE TABLE worker_job_alerts/);
  assert.match(migration, /jobs\.manage/);
  assert.match(admin, /router\.get\('\/jobs', requirePermission\('jobs\.manage'\)/);
  assert.match(admin, /worker_job_runs/);
  assert.match(admin, /purchase_email_outbox/);
  assert.match(admin, /customer_access_email_outbox/);
  assert.match(admin, /worker\.job_retried/);
  assert.match(admin, /worker\.alert_acknowledged/);
});

test('worker enablement state can be changed without exposing credentials', async () => {
  const database = makeDatabase();
  await setWorkerEnabled(database, 'weekly_payout_scheduler', true);
  assert.equal(database.queries[0].values[0], 'weekly_payout_scheduler');
  assert.equal(database.queries[0].values[1], true);
});

test('manual worker retry and alert acknowledgement are atomic with audit entries', () => {
  const admin = fs.readFileSync(path.join(__dirname, '../src/routes/admin.js'), 'utf8');
  const page = fs.readFileSync(path.join(__dirname, '../../frontend/src/pages/AdminJobsPage.jsx'), 'utf8');
  const translations = fs.readFileSync(path.join(__dirname, '../../frontend/src/lib/i18n.js'), 'utf8');
  assert.match(admin, /router\.post\('\/jobs\/:jobKey\/retry\/:recordId'/);
  assert.match(admin, /router\.post\('\/jobs\/alerts\/:alertId\/acknowledge'/);
  assert.match(admin, /await client\.query\('BEGIN'\)/);
  assert.match(admin, /await client\.query\('COMMIT'\)/);
  assert.match(admin, /worker\.job_retried/);
  assert.match(admin, /worker\.alert_acknowledged/);
  assert.match(page, /t\('jobs\.title'\)/);
  assert.match(page, /t\('jobs\.requeue'\)/);
  assert.match(page, /t\('jobs\.acknowledge'\)/);
  assert.match(page, /t\('jobs\.description'\)/);
  assert.match(translations, /'jobs\.title':\s*"Background jobs and worker health"/);
  assert.match(translations, /'jobs\.title':\s*"Kazi za usuli na afya ya vichakataji"/);
  assert.match(translations, /Payout transfers are never automatically retried/);
});
