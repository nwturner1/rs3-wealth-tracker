import assert from 'node:assert/strict';
import test from 'node:test';
import { usesSharedBackup } from '../backup-autosave.js';

test('shared backup writes are enabled only for the published tracker', () => {
  assert.equal(usesSharedBackup(new URL('https://nwturner1.github.io/rs3-wealth-tracker/')), true);
  const previews = [
    'http://127.0.0.1:8765/rs3-wealth-tracker/',
    'http://localhost:8765/rs3-wealth-tracker/',
    'https://nwturner1.github.io/rs3-wealth-tracker-preview/',
    'https://example.org/rs3-wealth-tracker/'
  ];
  for (const url of previews) assert.equal(usesSharedBackup(new URL(url)), false, url);
});
