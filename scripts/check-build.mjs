import assert from 'node:assert/strict';
import { readFile, readdir, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../dist/', import.meta.url));
const html = await readFile(resolve(root, 'index.html'), 'utf8');
for (const match of html.matchAll(/(?:src|href)="\.\/([^"?#]+)(?:\?[^"#]*)?"/g))
  await stat(resolve(root, match[1]));
for (const name of [
  'app.js',
  'shared-dialog.js',
  'vendor/msal-browser.js',
  'vendor/msal-redirect.js',
  'redirect.html',
])
  await stat(resolve(root, name));
assert(!(await readdir(root)).includes('node_modules'));
assert(!(await readdir(root)).includes('src'));
const callback = await readFile(resolve(root, 'redirect.html'), 'utf8');
for (const source of [html, callback]) {
  const policy = source.match(
    /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/,
  )?.[1];
  assert(policy, 'Missing Content Security Policy');
  const directives = new Map(
    policy.split(';').map((part) => {
      const [name, ...values] = part.trim().split(/\s+/);
      return [name, values];
    }),
  );
  assert.deepEqual(directives.get('script-src'), ["'self'"]);
  assert.deepEqual(directives.get('object-src'), ["'none'"]);
  assert.deepEqual(directives.get('base-uri'), ["'none'"]);
  assert(source.indexOf('Content-Security-Policy') < source.indexOf('<link'));
}
assert.equal((callback.match(/<script/g) || []).length, 1);
assert(callback.includes('./vendor/msal-redirect.js'));
assert(!callback.includes('app.js'));
const sw = await readFile(resolve(root, 'sw.js'), 'utf8');
assert(sw.includes('redirect.html') && sw.includes('msal-redirect.js'));
const cached = JSON.parse(
  sw.match(/const FILES = (\[[^\n]+\])/)[1].replaceAll("'", '"'),
);
assert(
  !cached.some(
    (path) =>
      path.includes('redirect.html') || path.includes('msal-redirect.js'),
  ),
);
for (const path of cached)
  await stat(resolve(root, path === './' ? 'index.html' : path.split('?')[0]));
const version = html.match(/app\.js\?v=(\d+)/)?.[1];
assert(
  version &&
    html.includes('style.css?v=' + version) &&
    sw.includes('standalone-' + version),
);
assert(
  cached.includes('./app.js?v=' + version) &&
    cached.includes('./style.css?v=' + version),
);
assert(!html.includes('__VERSION__') && !sw.includes('__PRECACHE__'));
for (const path of cached.filter((path) => path.includes('.js'))) {
  const source = await readFile(resolve(root, path.split('?')[0]), 'utf8');
  for (const match of source.matchAll(
    /(?:from\s*|import\()['"](\.\/[^'"]+)['"]/g,
  )) {
    assert(
      cached.includes(match[1]),
      `Offline cache is missing ${match[1]} imported by ${path}`,
    );
  }
}
const main = await readFile(resolve(root, 'app.js'), 'utf8');
for (const entry of [
  'setupOneDriveBackup',
  'createOneDriveAuth',
  'createOneDriveProvider',
  'createCloudBackup',
  'createPortfolioStore',
])
  assert(main.includes('function ' + entry));
assert(main.includes('./vendor/msal-browser.js'));
console.log('Deployment artifact and dedicated callback checks passed.');
