import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { messages, UI_LANGUAGES } from '../src/lib/i18n.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');
const files = [];
async function walk(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) await walk(fullPath);
    else if (/\.(?:js|jsx)$/.test(entry.name) && !entry.name.endsWith('/i18n.js')) files.push(fullPath);
  }
}
await walk(root);
const usedKeys = new Set();
for (const file of files) {
  const source = await readFile(file, 'utf8');
  for (const match of source.matchAll(/\bt\(\s*['"]([^'"]+)['"]\s*\)/g)) usedKeys.add(match[1]);
}
const missing = [];
for (const key of [...usedKeys].sort()) {
  for (const language of UI_LANGUAGES) {
    const value = messages[language.code]?.[key];
    if (typeof value !== 'string' || !value.trim()) missing.push(language.code + ':' + key);
  }
}
if (missing.length) {
  process.stderr.write('Missing interface translations:\n' + missing.map(value => ' - ' + value).join('\n') + '\n');
  process.exit(1);
}
process.stdout.write('Interface translation checks passed (' + usedKeys.size + ' keys across ' + UI_LANGUAGES.length + ' supported UI languages).\n');
