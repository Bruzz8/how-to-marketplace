const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const route = fs.readFileSync(path.join(__dirname, '../src/routes/legal.js'), 'utf8');
const governance = fs.readFileSync(path.join(__dirname, '../../database/migrations/007_admin_operations_and_governance.sql'), 'utf8');
const frontend = fs.readFileSync(path.join(__dirname, '../../frontend/src/pages/AdminLegalDocumentsPage.jsx'), 'utf8');
const translations = fs.readFileSync(path.join(__dirname, '../../frontend/src/lib/i18n.js'), 'utf8');
const publicPage = fs.readFileSync(path.join(__dirname, '../../frontend/src/pages/LegalDocumentPage.jsx'), 'utf8');

test('public legal documents are served only from published versions with requested-language fallback', () => {
  assert.match(route, /router\.get\('\/:documentType'/);
  assert.match(route, /status = 'published'/);
  assert.match(route, /language_code IN \(\$2, 'en'\)/);
  assert.match(route, /This legal document has not been published yet/);
  assert.match(publicPage, /\/api\/legal\//);
  assert.match(publicPage, /t\('legalPage\.loading'\)/);
  assert.match(publicPage, /LanguageSwitcher/);
  assert.match(translations, /'legalPage\.privacy':\s*"Privacy policy"/);
  assert.match(translations, /'legalPage\.privacy':\s*"Sera ya faragha"/);
});

test('legal document administration requires platform settings permission and immutable version publishing', () => {
  assert.match(route, /admin\.use\(authenticate, requireRole\(\.\.\.adminRoles\), requirePermission\('platform\.settings\.manage'\)\)/);
  assert.match(route, /WHERE id = \$1 AND status = 'draft'/);
  assert.match(route, /Published documents require a new version/);
  assert.match(route, /SET status = 'superseded'/);
  assert.match(route, /status = 'published', published_at = NOW\(\)/);
  assert.match(route, /legal_document\.published/);
  assert.match(governance, /CREATE TABLE legal_documents/);
  assert.match(governance, /UNIQUE \(document_type, version, language_code\)/);
});

test('admin legal workspace creates drafts, edits draft text and publishes approved complete content', () => {
  assert.match(frontend, /\/api\/legal\/admin\/documents/);
  assert.match(frontend, /t\('legalAdmin\.createVersion'\)/);
  assert.match(frontend, /t\('legalAdmin\.approvedText'\)/);
  assert.match(frontend, /t\('legalAdmin\.publishVersion'\)/);
  assert.match(frontend, /t\('legalAdmin\.description'\)/);
  assert.match(translations, /'legalAdmin\.createVersion':\s*"Create a new version"/);
  assert.match(translations, /'legalAdmin\.createVersion':\s*"Unda toleo jipya"/);
  assert.match(translations, /Never publish placeholder wording/);
});
test('creator onboarding requires the exact current published agreement and records acceptance atomically', () => {
  const creatorRoutes = fs.readFileSync(path.join(__dirname, '../src/routes/creators.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '../../frontend/src/App.jsx'), 'utf8');
  assert.match(creatorRoutes, /router\.get\('\/agreement', authenticate/);
  assert.match(creatorRoutes, /document_type = 'creator_agreement' AND status = 'published'/);
  assert.match(creatorRoutes, /router\.post\('\/onboarding', authenticate/);
  assert.match(creatorRoutes, /SELECT id FROM legal_documents[\s\S]*?document_type = 'creator_agreement' AND status = 'published'/);
  assert.match(creatorRoutes, /INSERT INTO legal_document_acceptances/);
  assert.match(creatorRoutes, /acceptance_context, ip_address, user_agent/);
  assert.match(app, /I have read and agree to this creator agreement/);
  assert.match(app, /agreementId: agreement\.id/);
});
