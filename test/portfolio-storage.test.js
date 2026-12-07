import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createPortfolioStore,
  PORTFOLIO_KEY,
  acquirePortfolioWriter,
  validatePortfolioData,
  portfolioDefaults,
} from '../src/storage/portfolio-store.js';

const portfolio = (quantity) => ({
  holdings: [
    {
      id: 995,
      name: 'Coins',
      category: 3,
      unit: 1,
      quantity,
      automatic: false,
    },
  ],
});
function fixture() {
  const values = new Map(),
    writes = [];
  let fail = false;
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      if (fail) throw Error('Storage full');
      writes.push(key);
      values.set(key, value);
    },
  };
  return {
    values,
    writes,
    storage,
    fail: (value) => {
      fail = value;
    },
    make: () => createPortfolioStore({ storage }),
  };
}

test('empty and imported portfolios receive Coins without replacing existing balances', () => {
  for (const game of ['rs3', 'osrs']) {
    const empty = validatePortfolioData({ holdings: [] }, game);
    assert.deepEqual(empty.holdings, [
      {
        id: 995,
        name: 'Coins',
        category: 3,
        quantity: 0,
        unit: 1,
        automatic: false,
      },
    ]);
    const existing = validatePortfolioData(portfolio(123), game);
    assert.equal(existing.holdings.length, 1);
    assert.equal(existing.holdings[0].quantity, 123);
    const invested = validatePortfolioData(
      { holdings: [{ ...portfolio(55).holdings[0], category: 4 }] },
      game,
    );
    assert.deepEqual(
      invested.holdings.map((item) => [item.category, item.quantity]),
      [
        [4, 55],
        [3, 0],
      ],
    );
  }
});

test('existing records persist default Coins together once and retain old data if the write fails', () => {
  const f = fixture();
  const old = JSON.stringify({
    version: 1,
    revision: 7,
    portfolios: {
      rs3: { ...portfolioDefaults, holdings: [] },
      osrs: { ...portfolioDefaults, holdings: [] },
    },
  });
  f.values.set(PORTFOLIO_KEY, old);
  const store = f.make();
  f.fail(true);
  assert.throws(() => store.migrate(), /Storage full/);
  assert.equal(f.values.get(PORTFOLIO_KEY), old);
  f.fail(false);
  store.migrate();
  assert.deepEqual(f.writes, [PORTFOLIO_KEY]);
  for (const game of ['rs3', 'osrs'])
    assert.equal(
      JSON.parse(f.values.get(PORTFOLIO_KEY)).portfolios[game].holdings[0].name,
      'Coins',
    );
  store.migrate();
  assert.equal(f.writes.length, 1);
});

test('both games commit in one versioned write and failed writes leave the snapshot unchanged', () => {
  const f = fixture(),
    store = f.make();
  store.commit({ rs3: portfolio(10), osrs: portfolio(20) });
  assert.deepEqual(f.writes, [PORTFOLIO_KEY]);
  const before = store.read(),
    raw = f.values.get(PORTFOLIO_KEY);
  assert.equal(before.version, 1);
  assert.equal(before.revision, 1);
  f.fail(true);
  assert.throws(
    () => store.commit({ rs3: portfolio(11), osrs: portfolio(21) }),
    /Storage full/,
  );
  assert.deepEqual(store.read(), before);
  assert.equal(f.values.get(PORTFOLIO_KEY), raw);
});

test('validation precedes the write and returned records are detached', () => {
  const f = fixture(),
    store = f.make();
  assert.throws(() =>
    store.commit({ rs3: portfolio(10), osrs: portfolio(-1) }),
  );
  assert.equal(f.writes.length, 0);
  store.commit({ rs3: portfolio(10) });
  const copy = store.read();
  copy.portfolios.rs3.holdings[0].quantity = 50;
  assert.equal(store.read().portfolios.rs3.holdings[0].quantity, 10);
});

test('validation preserves an explicitly cleared cost basis through a reload', () => {
  const f = fixture(),
    store = f.make();
  const data = portfolio(10);
  data.holdings[0].cost = null;
  store.commit({ rs3: data });
  assert.equal(store.read().portfolios.rs3.holdings[0].cost, null);
  assert.equal(f.make().read().portfolios.rs3.holdings[0].cost, null);
});

test('legacy portfolios migrate together without removing old data or writing on failure', () => {
  const f = fixture();
  f.values.set('rs3-holdings', JSON.stringify(portfolio(10).holdings));
  f.values.set('osrs-holdings', JSON.stringify(portfolio(20).holdings));
  const store = f.make();
  f.fail(true);
  assert.throws(() => store.migrate(), /Storage full/);
  assert.equal(f.values.has(PORTFOLIO_KEY), false);
  assert.equal(store.read().portfolios.osrs.holdings[0].quantity, 20);
  f.fail(false);
  store.migrate();
  assert.deepEqual(f.writes, [PORTFOLIO_KEY]);
  assert.equal(f.values.has('rs3-holdings'), true);
  f.values.set('rs3-holdings', '[]');
  assert.equal(f.make().read().portfolios.rs3.holdings[0].quantity, 10);
});

test('malformed legacy data and unsupported records fail without overwriting storage', () => {
  const f = fixture();
  f.values.set('rs3-holdings', '{bad');
  assert.throws(f.make);
  assert.equal(f.writes.length, 0);
  f.values.set(
    PORTFOLIO_KEY,
    JSON.stringify({ version: 99, revision: 1, portfolios: {} }),
  );
  assert.throws(f.make, /version/i);
  assert.equal(f.writes.length, 0);
});

test('stale revisions and read-only instances cannot overwrite a newer portfolio', () => {
  const f = fixture(),
    a = f.make(),
    b = f.make();
  a.commit({ rs3: portfolio(10) });
  assert.throws(() => b.commit({ osrs: portfolio(20) }), /another|changed/i);
  const readonly = createPortfolioStore({
    storage: f.storage,
    canWrite: () => false,
  });
  assert.throws(
    () => readonly.commit({ rs3: portfolio(11) }),
    /another|read.only/i,
  );
  assert.equal(f.make().read().portfolios.rs3.holdings[0].quantity, 10);
});

test('writer ownership is exclusive, releases for reloads and fails closed without Web Locks', async () => {
  let held = false;
  const locks = {
    request: async (name, options, callback) => {
      if (held) return callback(null);
      held = true;
      try {
        return await callback({ name });
      } finally {
        held = false;
      }
    },
  };
  const first = await acquirePortfolioWriter(locks),
    second = await acquirePortfolioWriter(locks);
  assert.equal(first.writable, true);
  assert.equal(second.writable, false);
  await first.release();
  const next = await acquirePortfolioWriter(locks);
  assert.equal(next.writable, true);
  await next.release();
  assert.equal((await acquirePortfolioWriter(null)).writable, false);
});
