import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const failures = [];
const requirePattern = (source, pattern, message) => {
  if (!pattern.test(source)) failures.push(message);
};

const app = read('src/App.jsx');
const styles = read('src/styles.css');
const storefront = read('src/pages/StorefrontPage.jsx');
const creatorDashboard = read('src/pages/CreatorDashboard.jsx');
const creatorTutorials = read('src/pages/CreatorTutorials.jsx');
const adminDashboard = read('src/pages/AdminDashboard.jsx');

requirePattern(app, /className="skip-link"[^>]*href="#main-content"/, 'Global skip-to-main-content link is missing.');
requirePattern(app, /aria-expanded=\{menuOpen\}/, 'Mobile navigation does not expose its expanded state.');
requirePattern(app, /aria-controls="main-navigation"/, 'Mobile navigation toggle is missing its controlled-navigation relationship.');
requirePattern(app, /event\.key === 'Escape'/, 'Mobile navigation cannot be dismissed with Escape.');
requirePattern(styles, /:focus-visible/, 'Visible keyboard focus styles are missing.');
requirePattern(styles, /prefers-reduced-motion:\s*reduce/, 'Reduced-motion preferences are not respected.');

for (const [name, source] of [
  ['home/auth/account routes', app],
  ['storefront', storefront],
  ['creator dashboard', creatorDashboard],
  ['creator tutorial workspace', creatorTutorials],
  ['admin workspace', adminDashboard],
]) {
  requirePattern(source, /id="main-content"/, name + ' is missing the skip-link destination.');
  const navTags = [...source.matchAll(/<nav\b([^>]*)>/g)];
  for (const [index, match] of navTags.entries()) {
    if (!/aria-label=|aria-labelledby=/.test(match[1])) {
      failures.push(name + ' navigation landmark ' + (index + 1) + ' has no accessible name.');
    }
  }
}

requirePattern(storefront, /<input[^>]*aria-label=(?:"Search products"|\{t\('store\.searchProducts'\)\})/, 'Catalogue search input needs an explicit accessible name.');
requirePattern(storefront, /aria-live="polite"/, 'Product version price changes need a polite live announcement.');
requirePattern(adminDashboard, /role="region" aria-label=(?:"Financial overview table"|\{t\('admin\.financialOverviewTable'\)\}) tabIndex="0"/, 'Scrollable financial table is not keyboard accessible.');
requirePattern(adminDashboard, /<th scope="col">/, 'Financial data table column headers need explicit scope.');
requirePattern(styles, /\.mobile-menu-toggle\{min-width:44px;min-height:44px/, 'Mobile navigation toggle touch target is too small.');

if (failures.length) {
  console.error('Accessibility smoke checks failed:');
  for (const failure of failures) console.error('- ' + failure);
  process.exitCode = 1;
} else {
  console.log('Accessibility smoke checks passed (semantic landmarks, skip navigation, keyboard focus, reduced motion and key control labels).');
}
