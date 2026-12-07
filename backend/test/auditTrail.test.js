const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('audit records are immutable at database level and indexed for investigation', () => {
  const migration = fs.readFileSync(path.join(__dirname, '../../database/migrations/007_admin_operations_and_governance.sql'), 'utf8');
  const integration = fs.readFileSync(path.join(__dirname, 'ledgerPostgres.integration.test.js'), 'utf8');
  assert.match(migration, /CREATE FUNCTION prevent_audit_log_mutation/);
  assert.match(migration, /BEFORE UPDATE OR DELETE ON audit_logs/);
  assert.match(migration, /audit_logs_actor_idx/);
  assert.match(migration, /audit_logs_entity_idx/);
  assert.match(migration, /audit_logs_action_idx/);
  assert.match(integration, /audit log records reject update and delete/);
});

test('admin audit viewer requires audit.read and never exposes raw before/after payloads', () => {
  const admin = fs.readFileSync(path.join(__dirname, '../src/routes/admin.js'), 'utf8');
  const page = fs.readFileSync(path.join(__dirname, '../../frontend/src/pages/AdminAuditLogsPage.jsx'), 'utf8');
  const translations = fs.readFileSync(path.join(__dirname, '../../frontend/src/lib/i18n.js'), 'utf8');
  const start = admin.indexOf("router.get('/audit-logs'");
  const route = admin.slice(start, admin.indexOf('\n});', start) + 4);
  assert.match(route, /requirePermission\('audit\.read'\)/);
  assert.match(route, /COUNT\(\*\) OVER\(\)::int AS total_count/);
  assert.match(route, /LIMIT \$5 OFFSET \$6/);
  assert.doesNotMatch(route, /before_data|after_data/);
  assert.match(page, /t\('audit\.title'\)/);
  assert.match(page, /t\('audit\.filter'\)/);
  assert.match(translations, /'audit\.title':\s*"Immutable admin audit trail"/);
  assert.match(translations, /'audit\.title':\s*"Rekodi isiyobadilika ya ukaguzi wa msimamizi"/);
});
