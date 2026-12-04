import assert from 'node:assert/strict';
import test from 'node:test';
import { backupPickerOptions, backupPortfolios, pickBackupFile, usesSharedBackup } from '../backup-autosave.js';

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

test('Restore shares the backup folder ID and only reads the selected file', async () => {
  const file = { name: 'rs3-portfolio-backup.json' };
  const selected = await pickBackupFile(async options => {
    assert.equal(options, backupPickerOptions);
    assert.equal(options.id, 'rs3-backup');
    assert.deepEqual(options.types[0].accept, { 'application/json': ['.json'] });
    return [{
      getFile: async () => file,
      createWritable: () => assert.fail('Restore must only read the backup')
    }];
  });
  assert.equal(selected, file);
});

test('cancelling file selection leaves the picker error available to the caller', async () => {
  const cancelled = new DOMException('No file selected', 'AbortError');
  await assert.rejects(pickBackupFile(async () => { throw cancelled; }), error => error === cancelled);
  assert.equal(await pickBackupFile(async () => []), null);
});

test('a backup can contain both games and legacy unmarked portfolios restore into RS3', () => {
  const rs3 = { holdings: [], history: [] };
  const osrs = { holdings: [{ id: 4151 }], history: [] };
  assert.deepEqual(backupPortfolios({ portfolios: { rs3, osrs } }), { rs3, osrs });
  assert.deepEqual(backupPortfolios(rs3), { rs3 });
  assert.deepEqual(backupPortfolios({ portfolios: { rs3: null, osrs } }), { osrs });
  assert.throws(() => backupPortfolios({ portfolios: { rs3, osrs: {} } }), /Invalid portfolio/);
  assert.throws(() => backupPortfolios({ portfolios: { invalid: rs3 } }), /Unrecognized game/);
});
