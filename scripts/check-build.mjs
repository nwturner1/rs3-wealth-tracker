import assert from 'node:assert/strict';
import { readFile, readdir, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../dist/', import.meta.url));
const html = await readFile(resolve(root, 'index.html'), 'utf8');
for (const match of html.matchAll(/(?:src|href)="\.\/([^"?#]+)(?:\?[^"#]*)?"/g)) await stat(resolve(root, match[1]));
for (const name of ['onedrive-auth.js', 'onedrive-provider.js', 'cloud-backup.js', 'onedrive-backup.js', 'vendor/msal-browser.js', 'vendor/msal-redirect.js', 'redirect.html']) await stat(resolve(root, name));
assert(!(await readdir(root)).includes('node_modules'));
const callback = await readFile(resolve(root, 'redirect.html'), 'utf8');
assert.equal((callback.match(/<script/g) || []).length, 1);
assert(callback.includes('./vendor/msal-redirect.js'));
assert(!callback.includes('app.js'));
const sw = await readFile(resolve(root, 'sw.js'), 'utf8');
assert(sw.includes('redirect.html') && sw.includes('msal-redirect.js'));
const cached = JSON.parse(sw.match(/const FILES = (\[[^\n]+\])/)[1].replaceAll("'", '"'));
assert(!cached.some(path => path.includes('redirect.html') || path.includes('msal-redirect.js')));
for (const path of cached.filter(path => path.includes('.js'))) {
  const source = await readFile(resolve(root, path.split('?')[0]), 'utf8');
  for (const match of source.matchAll(/(?:from\s*|import\()['"](\.\/[^'"]+)['"]/g)) {
    assert(cached.includes(match[1]), `Offline cache is missing ${match[1]} imported by ${path}`);
  }
}
const main = await readFile(resolve(root, 'app.js'), 'utf8');
assert(main.includes('onedrive-backup.js?v=103'));
console.log('Deployment artifact and dedicated callback checks passed.');
