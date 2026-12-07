import { backupPortfolios, backupEditSignature } from '../src/backup/format.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  backupPickerOptions,
  pickBackupFile,
  usesSharedBackup,
} from '../src/backup/file-autosave.js';

test('backup comparison ignores generated quotes/history but preserves user edits and ordering', () => {
  const backup = {
    portfolios: {
      rs3: {
        holdings: [
          {
            id: 1,
            quantity: 2,
            automatic: true,
            unit: 10,
            tradeTime: 1,
            method: 'Midpoint',
          },
        ],
        history: [{ date: '2026-12-01', value: 20 }],
        sales: [],
      },
    },
  };
  const signature = (value) => backupEditSignature(JSON.stringify(value));
  const refreshed = structuredClone(backup);
  Object.assign(refreshed.portfolios.rs3.holdings[0], {
    unit: 100,
    tradeTime: 2,
    method: 'Last known price',
  });
  refreshed.portfolios.rs3.history.push({ date: '2026-12-02', value: 200 });
  assert.equal(signature(backup), signature(refreshed));
  refreshed.portfolios.rs3.holdings[0].quantity = 3;
  assert.notEqual(signature(backup), signature(refreshed));
  const manual = structuredClone(backup);
  manual.portfolios.rs3.holdings[0].automatic = false;
  const edited = structuredClone(manual);
  edited.portfolios.rs3.holdings[0].unit = 11;
  assert.notEqual(signature(manual), signature(edited));
  const sale = structuredClone(backup);
  sale.portfolios.rs3.sales.push({ quantity: 1 });
  assert.notEqual(signature(backup), signature(sale));
});

test('shared backup writes are enabled only for the published tracker', () => {
  assert.equal(
    usesSharedBackup(
      new URL('https://nwturner1.github.io/rs3-wealth-tracker/'),
    ),
    true,
  );
  const previews = [
    'http://127.0.0.1:8765/rs3-wealth-tracker/',
    'http://localhost:8765/rs3-wealth-tracker/',
    'https://nwturner1.github.io/rs3-wealth-tracker-preview/',
    'https://example.org/rs3-wealth-tracker/',
  ];
  for (const url of previews)
    assert.equal(usesSharedBackup(new URL(url)), false, url);
});

test('default zero-balance Coins do not create unsynced edits, while balance changes do', () => {
  const backup = { portfolios: { rs3: { holdings: [], sales: [] } } };
  const signature = (value) => backupEditSignature(JSON.stringify(value));
  const updated = structuredClone(backup);
  updated.portfolios.rs3.holdings.push({
    id: 995,
    name: 'Coins',
    category: 3,
    quantity: 0,
    unit: 1,
    automatic: false,
  });
  assert.equal(signature(backup), signature(updated));
  assert.notEqual(
    backupEditSignature(JSON.stringify(updated), { includeDefaultCoins: true }),
    signature(updated),
  );
  updated.portfolios.rs3.holdings[0].quantity = 1;
  assert.notEqual(signature(backup), signature(updated));
});

test('Restore shares the backup folder ID and only reads the selected file', async () => {
  const file = { name: 'rs3-portfolio-backup.json' };
  const selected = await pickBackupFile(async (options) => {
    assert.equal(options, backupPickerOptions);
    assert.equal(options.id, 'rs3-backup');
    assert.deepEqual(options.types[0].accept, {
      'application/json': ['.json'],
    });
    return [
      {
        getFile: async () => file,
        createWritable: () => assert.fail('Restore must only read the backup'),
      },
    ];
  });
  assert.equal(selected, file);
});

test('cancelling file selection leaves the picker error available to the caller', async () => {
  const cancelled = new DOMException('No file selected', 'AbortError');
  await assert.rejects(
    pickBackupFile(async () => {
      throw cancelled;
    }),
    (error) => error === cancelled,
  );
  assert.equal(await pickBackupFile(async () => []), null);
});

test('a backup can contain both games and legacy unmarked portfolios restore into RS3', () => {
  const rs3 = { holdings: [], history: [] };
  const osrs = { holdings: [{ id: 4151 }], history: [] };
  assert.deepEqual(backupPortfolios({ portfolios: { rs3, osrs } }), {
    rs3,
    osrs,
  });
  assert.deepEqual(backupPortfolios(rs3), { rs3 });
  assert.deepEqual(backupPortfolios({ portfolios: { rs3: null, osrs } }), {
    osrs,
  });
  assert.throws(
    () => backupPortfolios({ portfolios: { rs3, osrs: {} } }),
    /Invalid portfolio/,
  );
  assert.throws(
    () => backupPortfolios({ portfolios: { invalid: rs3 } }),
    /Unrecognized game/,
  );
});
