import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');
const language = read('src/lib/LanguageContext.jsx');
const dictionary = read('src/lib/i18n.js');
const storefront = read('src/pages/StorefrontPage.jsx');
const creatorProfile = read('src/pages/CreatorProfilePage.jsx');
const creatorDashboard = read('src/pages/CreatorDashboard.jsx');
const adminDashboard = read('src/pages/AdminDashboard.jsx');
const customerAccess = read('src/pages/CustomerAccessPages.jsx');
const paymentStatus = read('src/pages/PaymentStatusPage.jsx');
const productRequests = read('src/pages/ProductRequestsPage.jsx');
const checkout = read('src/pages/CheckoutPage.jsx');
const support = read('src/pages/SupportPage.jsx');
const privacy = read('src/pages/PrivacyControlsPage.jsx');

assert.match(language, /preferredLanguage/);
assert.match(language, /preferredTimezone|timezone/);
assert.match(language, /PATCH/);
assert.match(dictionary, /^\s*en:\s*\{/m);
assert.match(dictionary, /^\s*sw:\s*\{/m);

const routedPages = [
  'AdminAnalyticsPage.jsx', 'AdminAuditLogsPage.jsx', 'AdminDashboard.jsx',
  'AdminJobsPage.jsx', 'AdminLegalDocumentsPage.jsx', 'AdminOrderOperationsPage.jsx',
  'AdminProductRequestsPage.jsx', 'AdminSettingsPage.jsx', 'AdminSupportPage.jsx',
  'AdminUsersPage.jsx', 'CheckoutPage.jsx', 'CreatorDashboard.jsx',
  'CreatorProfilePage.jsx', 'CreatorTutorials.jsx', 'CustomerAccessPages.jsx',
  'LegalDocumentPage.jsx', 'NotificationCenterPage.jsx', 'PaymentStatusPage.jsx',
  'PrivacyControlsPage.jsx', 'ProductRequestsPage.jsx', 'StorefrontPage.jsx', 'SupportPage.jsx',
];
for (const page of routedPages) {
  const source = read('src/pages/' + page);
  assert.match(source, /useLanguage|LanguageSwitcher/, page + ' must expose the language preference context');
}

assert.match(storefront, /locale\s*\}\)/);
assert.match(storefront, /store\.approximatePrice/);
assert.match(storefront, /store\.rateAsOf/);
assert.match(storefront, /store\.rateUpdated/);
assert.match(storefront, /store\.rateDisclosure/);
assert.match(storefront, /money\(product, locale\)/);
assert.match(creatorProfile, /\?locale=\$\{encodeURIComponent\(locale\)\}/);

assert.match(productRequests, /\/api\/catalogue\/languages/);
assert.match(productRequests, /LanguageSwitcher/);
assert.match(paymentStatus, /useLanguage/);
assert.match(paymentStatus, /LanguageSwitcher/);
assert.match(checkout, /checkout\.finalPurchasePolicy/);
assert.match(checkout, /checkout\.emailPlaceholder/);
assert.match(checkout, /locale=\$\{encodeURIComponent\(locale\)\}/);
assert.match(checkout, /data\.selectedVersion\.currency_code/);
assert.match(support, /support\.supportOrderPlaceholder/);
assert.match(privacy, /privacy\.privacyDescriptionPlaceholder/);
assert.match(storefront, /store\.searchFilters/);
assert.match(storefront, /store\.cataloguePages/);

assert.match(customerAccess, /toLocaleString\(locale, \{ dateStyle: 'medium', timeStyle: 'short', timeZone: timezone \}\)/);
assert.match(creatorDashboard, /toLocaleString\(locale, \{ timeZone: timezone \}\)/);
assert.match(adminDashboard, /toLocaleString\(locale, \{ timeZone: timezone \}\)/);
assert.match(adminDashboard, /admin\.accessRequired/);
assert.match(adminDashboard, /admin\.overviewTitle/);

console.log('Internationalization integration contract checks passed.');
