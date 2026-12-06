const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const route = fs.readFileSync(path.join(root, 'backend/src/routes/productTranslations.js'), 'utf8');
const catalogue = fs.readFileSync(path.join(root, 'backend/src/routes/catalogue.js'), 'utf8');
const migration = fs.readFileSync(path.join(root, 'database/migrations/044_product_translations.sql'), 'utf8');
const server = fs.readFileSync(path.join(root, 'backend/src/server.js'), 'utf8');

test('product translation storage separates editable submissions from approved public copy', () => {
  assert.match(migration, /CREATE TABLE product_translations/);
  assert.match(migration, /UNIQUE \(product_id, locale_code\)/);
  assert.match(migration, /draft_title VARCHAR\(220\) NOT NULL/);
  assert.match(migration, /approved_title VARCHAR\(220\)/);
  assert.match(migration, /status IN \('pending', 'approved', 'rejected'\)/);
  assert.match(migration, /REFERENCES supported_locales\(locale_code\)/);
  assert.match(migration, /product_translations_review_queue_idx/);
});

test('creator and company product translation routes enforce owner roles and permissions', () => {
  assert.match(route, /router\.use\(authenticate, requireRole\('creator'\)\)/);
  assert.match(route, /requireRole\('super_admin', 'platform_admin'\), requirePermission\('company_products\.manage'\)/);
  assert.match(route, /creator_user_id !== userId/);
  assert.match(route, /creator_status !== 'approved'/);
  assert.match(route, /isSupportedLocale\(database, localeCode\)/);
  assert.match(route, /localeCode === owned\.product\.language_code/);
});

test('translation resubmission retains the last approved copy until moderator approval', () => {
  assert.match(route, /status = 'pending'/);
  assert.match(route, /draft_title = EXCLUDED\.draft_title/);
  assert.doesNotMatch(route, /approved_title = EXCLUDED\.approved_title/);
  assert.match(route, /approved_title = draft_title/);
  assert.match(route, /approved_description = draft_description/);
  assert.match(route, /product\.translation_submitted/);
  assert.match(route, /product\.translation_approved/);
  assert.match(route, /product\.translation_rejected/);
});

test('product translation moderation is restricted to product moderators and requires rejection notes', () => {
  assert.match(route, /requirePermission\('products\.moderate'\)/);
  assert.match(route, /decision === 'rejected' && \(notes\.length < 5/);
  assert.match(route, /FOR UPDATE/);
  assert.match(route, /INSERT INTO audit_logs/);
});

test('public catalogue uses only approved translation snapshots and falls back to original content', () => {
  assert.match(catalogue, /COALESCE\(localized\.approved_title, p\.title\)/);
  assert.match(catalogue, /COALESCE\(pt\.approved_title, p\.title\)/);
  assert.match(catalogue, /approved_title IS NOT NULL/);
  assert.match(catalogue, /locale_code = \\$2|locale_code = \\$\{localeParameter\}/);
  assert.match(server, /createCreatorProductTranslationsRouter\(pool\)/);
  assert.match(server, /createCompanyProductTranslationsRouter\(pool\)/);
  assert.match(server, /createAdminProductTranslationReviewRouter\(pool\)/);
});
