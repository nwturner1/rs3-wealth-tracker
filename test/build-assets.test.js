import test from 'node:test';
import assert from 'node:assert/strict';
import { assetMetadata } from '../scripts/assets.mjs';

test('asset metadata versions content and excludes authentication callbacks from the cache', () => {
  const files = new Map([
    ['app.js', Buffer.from('app')],
    ['style.css', Buffer.from('style')],
    ['index.html', Buffer.from('html')],
    ['shared-dialog.js', Buffer.from('dialog')],
    ['redirect.html', Buffer.from('callback')],
    ['vendor/msal-redirect.js', Buffer.from('bridge')],
    ['vendor/msal-browser.js', Buffer.from('sdk')],
    ['sw.js', Buffer.from('worker')],
  ]);
  const before = assetMetadata(files);
  assert.equal(Number.isSafeInteger(Number(before.version)), true);
  assert(before.cache.includes('./app.js?v=' + before.version));
  assert(before.cache.includes('./style.css?v=' + before.version));
  assert(before.cache.includes('./shared-dialog.js'));
  assert(before.cache.includes('./vendor/msal-browser.js'));
  assert(!before.cache.some((url) => /redirect|sw\.js/.test(url)));
  assert.deepEqual(assetMetadata(new Map([...files].reverse())), before);
  files.set('app.js', Buffer.from('changed'));
  assert.notEqual(assetMetadata(files).version, before.version);
});
