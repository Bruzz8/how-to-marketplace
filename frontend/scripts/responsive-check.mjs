import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const css = read('src/styles.css');
const index = read('index.html');
const storefront = read('src/pages/StorefrontPage.jsx');
const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };

check(/name="viewport" content="width=device-width, initial-scale=1\.0"/.test(index), 'Viewport meta must use device width and initial scale.');
check(/@media\(max-width:850px\)/.test(css), 'Tablet layout breakpoint is missing.');
check(/@media\(max-width:650px\)/.test(css), 'Mobile navigation/layout breakpoint is missing.');
check(/@media\(max-width:390px\)/.test(css), 'Narrow-phone layout breakpoint is missing.');
check(/body\{margin:0;min-width:320px\}/.test(css), 'Document must remain usable at 320 CSS pixels.');
check(/\.workspace-shell\{display:block\}/.test(css), 'Workspace sidebar must collapse into a mobile layout.');
check(/\.workspace-sidebar nav\{display:flex;overflow-x:auto/.test(css), 'Workspace navigation must remain scrollable on narrow screens.');
check(/\.workspace-table-wrap\{width:100%;overflow-x:auto/.test(css), 'Wide financial tables must scroll within their own container.');
check(/repeat\(auto-fit,minmax\(min\(100%,260px\),1fr\)\)/.test(storefront), 'Storefront cards must use a fluid responsive grid.');
check(/img,video,canvas,svg\{max-width:100%\}/.test(css), 'Media must not exceed its responsive container.');
check(/@media\(max-width:360px\)/.test(css), 'Very narrow phone spacing adjustments are missing.');

if (failures.length) {
  console.error('Responsive smoke checks failed:');
  for (const failure of failures) console.error('- ' + failure);
  process.exitCode = 1;
} else {
  console.log('Responsive smoke checks passed (viewport metadata, mobile/tablet breakpoints, fluid cards, contained media and scrollable workspace tables).');
}
