import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  INVESTMENTS,
  buildChartEntries,
  cachedTrades,
  holdingPriceUpdates,
  marketQuoteCounts,
  marketWithFallbacks,
  portfolioValues,
  readFlips,
  readPortfolio,
  recentTrades,
  reportedTrades,
  trackerGame,
  tradingCapital,
} from '../src/domain/portfolio.js';

const now = 1_800_000_000;
const stale = now - 8 * 86400;
const holding = (
  id,
  name,
  unit,
  quantity,
  category = 7,
  automatic = false,
) => ({ id, name, unit, quantity, category, automatic });
const trade = (unit, time, side = 'Instant buy') => ({ unit, time, side });

test('Old School uses its own market and a populated example portfolio', () => {
  const osrs = trackerGame('osrs');
  assert.equal(osrs.market, 'osrs');
  assert.equal(trackerGame('rs3').market, 'rs');
  assert.equal(trackerGame('unknown').id, 'rs3');
  const example = JSON.parse(
    readFileSync(
      new URL('../public/example-portfolio.json', import.meta.url),
      'utf8',
    ),
  );
  const sample = example.portfolios.osrs;
  assert(
    portfolioValues(readPortfolio(example.portfolios.rs3.holdings).holdings, 0)
      .total > 0,
  );
  const loaded = readPortfolio(sample.holdings, [], 0, osrs.id);
  assert(portfolioValues(loaded.holdings, 0, osrs.id).total > 0);
  assert(readFlips(sample.flips).length > 0);
});

test('Old School does not apply RS3 spirit shard handling to the same numeric item ID', () => {
  const holdings = [
    holding(12183, 'An item', 25, 200),
    holding(995, 'Coins', 1, 1000),
  ];
  const rs3 = portfolioValues(holdings, 0, 'rs3');
  const osrs = portfolioValues(holdings, 0, 'osrs');
  assert.equal(rs3.cash, 6000);
  assert.equal(osrs.cash, 1000);
  assert.equal(osrs.owned, 5000);
  assert.equal(
    buildChartEntries(holdings, osrs, 5, 'osrs').find(
      (entry) => entry.label === 'Cash',
    ).value,
    1000,
  );
});

test('Owned items includes legacy collectibles, other rares, and ordinary holdings', () => {
  const holdings = [
    holding(1044, 'Green partyhat', 30_000, 1, 0),
    holding(1042, 'Blue partyhat', 25_000, 2),
    holding(19311, 'Third age druidic cloak', 5000, 1, 6),
    holding(1513, 'Magic logs', 100, 10),
    holding(995, 'Coins', 1, 12_000),
    holding(12183, 'Spirit shards', 25, 200, 3),
    holding(565, 'Blood rune', 500, 20, INVESTMENTS),
  ];
  assert.deepEqual(portfolioValues(holdings, 6000), {
    owned: 86_000,
    cash: 17_000,
    investments: 10_000,
    trading: 6000,
    total: 119_000,
  });
  const cash = buildChartEntries(
    holdings,
    portfolioValues(holdings, 6000),
    5,
  ).find((entry) => entry.label === 'Cash');
  assert.ok(cash);
  assert.equal(cash.value, 17_000);
  assert.deepEqual(
    cash.details.map((item) => item.label),
    ['Coins', 'Spirit shards'],
  );
});

test('an item assigned to Invested contributes to Investments instead of Owned items', () => {
  const owned = holding(1042, 'Blue partyhat', 3000, 2);
  const invested = { ...owned, quantity: 1, category: INVESTMENTS };
  assert.deepEqual(portfolioValues([owned, invested], 0), {
    owned: 6000,
    cash: 0,
    investments: 3000,
    trading: 0,
    total: 9000,
  });
});

test('the chart limits individual holdings and preserves the full group totals', () => {
  const holdings = [
    holding(1044, 'Green partyhat', 1400, 2),
    holding(1513, 'Magic logs', 10, 400),
    holding(15259, 'Dragon pickaxe', 1000, 1),
    holding(995, 'Coins', 1, 12_000, 3),
    holding(565, 'Blood rune', 500, 20, INVESTMENTS),
    holding(536, 'Dragon bones', 0, 2),
  ];
  const values = portfolioValues(holdings, 5000);
  const entries = buildChartEntries(holdings, values, 1);
  assert.deepEqual(
    entries.map(({ label, value }) => [label, value]),
    [
      ['Cash', 12_000],
      ['Investments', 10_000],
      ['GE trading capital', 5000],
      ['Magic logs', 4000],
      ['Other holdings', 3800],
    ],
  );
  assert.deepEqual(
    entries
      .find((entry) => entry.label === 'Investments')
      .details.map((item) => item.label),
    ['Blood rune'],
  );
  assert.equal(
    entries.reduce((sum, entry) => sum + entry.value, 0),
    values.total,
  );
  assert.equal(
    buildChartEntries(holdings, values, 0).find(
      (entry) => entry.label === 'Other holdings',
    ).value,
    7800,
  );
  assert.deepEqual(buildChartEntries([], portfolioValues([], 0), 5), []);
});

test('a large chart limit shows holdings beyond ten, including details under Investments', () => {
  const owned = Array.from({ length: 5 }, (_, i) =>
    holding(i + 1, `Owned item ${i + 1}`, 1000 + i, 1),
  );
  const invested = Array.from({ length: 12 }, (_, i) =>
    holding(i + 20, `Invested item ${i + 1}`, 2000 + i, 1, INVESTMENTS),
  );
  const holdings = [...owned, ...invested];
  const values = portfolioValues(holdings, 0);
  const entries = buildChartEntries(holdings, values, 100);
  const investmentGroup = entries.find(
    (entry) => entry.label === 'Investments',
  );
  assert.equal(entries.filter((entry) => entry.group === 'owned').length, 5);
  assert.deepEqual(
    investmentGroup.details.map((item) => item.label),
    invested.map((item) => item.name).reverse(),
  );
  assert.equal(investmentGroup.value, values.investments);
  assert.equal(
    entries.reduce((sum, entry) => sum + entry.value, 0),
    values.total,
  );
  assert.equal(
    buildChartEntries(holdings, values, 3).find(
      (entry) => entry.label === 'Investments',
    ).details.length,
    3,
  );
});

test('Wiki trades use the newest timestamp and discard invalid quotes', () => {
  assert.deepEqual(
    reportedTrades(
      { high: 1800, highTime: now - 20, low: 1500, lowTime: now - 5 },
      now,
    ),
    [trade(1500, now - 5, 'Instant sell'), trade(1800, now - 20)],
  );
  assert.deepEqual(
    reportedTrades(
      { high: 1750, highTime: now - 1, low: 1500, lowTime: now - 2 },
      now,
    ),
    [trade(1750, now - 1), trade(1500, now - 2, 'Instant sell')],
  );
  assert.deepEqual(
    reportedTrades(
      { high: 0, highTime: now, low: 1300, lowTime: now + 301 },
      now,
    ),
    [],
  );
  assert.deepEqual(
    reportedTrades(
      { high: 1200.5, highTime: now, low: 1300, lowTime: null },
      now,
    ),
    [],
  );
});

test('automatic holding prices use available quotes and retain saved values when missing', () => {
  const holdings = [
    holding(1, 'Fresh', 50, 2, 7, true),
    holding(2, 'Stale', 50, 2, 7, true),
    holding(3, 'First quote', 0, 2, 7, true),
    holding(4, 'Manual', 50, 2),
    holding(5, 'Missing', 50, 2, 7, true),
    holding(6, 'Overflow', 1, Number.MAX_SAFE_INTEGER, 7, true),
    holding(995, 'Coins', 1, 3, 3, true),
  ];
  const updates = holdingPriceUpdates(
    holdings,
    {
      1: [trade(100, now)],
      2: [trade(125, stale)],
      3: [trade(140, stale, 'Instant sell')],
      4: [trade(150, now)],
      6: [trade(2, now)],
      995: [trade(2, now)],
    },
    now,
  );
  assert.deepEqual(
    holdings.map((_, index) => updates[index] ?? null),
    [
      { unit: 100, time: now, method: 'Latest instant buy' },
      { unit: 125, time: stale, method: 'Latest instant buy' },
      { unit: 140, time: stale, method: 'Latest instant sell' },
      null,
      null,
      null,
      null,
    ],
  );
});

test('GE trading capital multiplies midpoint or single quotes by each active flip quantity', () => {
  const latestMarket = {
    itemTrades: {
      4151: reportedTrades(
        { high: 4000, highTime: now - 10, low: 3000, lowTime: now - 1 },
        now,
      ),
      561: [trade(700, now)],
    },
  };
  const flips = [
    { id: 4151, quantity: 3, buy: 8000, target: 9000 },
    { id: 561, quantity: 10 },
    { id: 536, quantity: 4 },
  ];
  assert.equal(tradingCapital(flips, latestMarket, now), 17_500);
  assert.equal(tradingCapital(flips, null, now), 0);
  assert.deepEqual(
    cachedTrades(561, { latestTrades: { 561: trade(700, now) } }),
    [trade(700, now)],
  );
  const legacy = {
    trades: [
      { id: 4151, ...trade(4000, now - 10) },
      { id: 4151, ...trade(3000, now - 1, 'Instant sell') },
    ],
  };
  assert.equal(tradingCapital(flips, legacy, now), 10500);
});

test('refresh counts distinct non-Coins IDs and only fresh tradeable quotes', () => {
  const holdings = [{ id: 995 }, { id: 1044 }, { id: 565 }, { id: 536 }];
  const flips = [{ id: 1044 }, { id: 4151 }];
  const market = {
    at: now * 1000,
    itemTrades: {
      995: [trade(1, now)],
      1044: [trade(2000, now)],
      565: [trade(4000, stale)],
      4151: [trade(1600, now)],
    },
  };
  assert.deepEqual(marketQuoteCounts(holdings, flips, market, now), {
    quoted: 2,
    tracked: 4,
  });
  assert.deepEqual(marketQuoteCounts(holdings, flips, null, now), {
    quoted: 0,
    tracked: 4,
  });
});

test('Owned and Invested Coins alone do not count as tracked quotes', () => {
  const holdings = [
    { id: 995, category: 3 },
    { id: 995, category: 4 },
  ];
  const market = { itemTrades: { 995: [trade(1, now)] } };
  assert.deepEqual(marketQuoteCounts(holdings, [], market, now), {
    quoted: 0,
    tracked: 0,
  });
  assert.deepEqual(marketQuoteCounts(holdings, [], null, now), {
    quoted: 0,
    tracked: 0,
  });
});

test('Recent market activity includes trades below 1,000 GP in newest-first order', () => {
  const market = {
    itemTrades: {
      4151: [trade(999, now), trade(1800, now - 2, 'Instant sell')],
      561: [trade(1000, now - 1)],
      565: [trade(5000, now)],
    },
  };
  assert.deepEqual(recentTrades([4151, 561], market), [
    { id: 4151, ...trade(999, now) },
    { id: 561, ...trade(1000, now - 1) },
    { id: 4151, ...trade(1800, now - 2, 'Instant sell') },
  ]);
});

test('RS3 Spirit Shards use a fixed 25 GP price and ignore live quotes while OSRS remains game-specific', () => {
  const quotes = {
    itemTrades: { 12183: [trade(25, now)] },
    valuations: { 12183: { unit: 20, time: now - 50, method: 'Manual' } },
  };
  assert.deepEqual(cachedTrades(12183, quotes, 'rs3'), []);
  assert.deepEqual(cachedTrades(12183, quotes, 'osrs'), [trade(25, now)]);
  assert.deepEqual(recentTrades([12183], quotes, 'rs3'), []);
  assert.deepEqual(recentTrades([12183], quotes, 'osrs'), [
    { id: 12183, ...trade(25, now) },
  ]);
  assert.equal(
    holdingPriceUpdates(
      [holding(12183, 'Spirit shards', 20, 10, 3, true)],
      quotes.itemTrades,
      now,
      'rs3',
    )[0],
    undefined,
  );
  assert.deepEqual(
    holdingPriceUpdates(
      [holding(12183, 'An item', 20, 10, 7, true)],
      quotes.itemTrades,
      now,
      'osrs',
    )[0],
    { unit: 25, time: now, method: 'Latest instant buy' },
  );
  const rs3Shard = readPortfolio(
    [holding(12183, 'Spirit shards', 20, 10, 3, true)],
    [],
    0,
    'rs3',
  ).holdings[0];
  assert.equal(rs3Shard.unit, 25);
  assert.equal(rs3Shard.automatic, false);
  assert.equal(
    readPortfolio(
      [holding(12183, 'Another item', 20, 10, 7, true)],
      [],
      0,
      'osrs',
    ).holdings[0].unit,
    20,
  );
  assert.equal(
    tradingCapital([{ id: 12183, quantity: 10 }], quotes, now, 'rs3'),
    250,
  );
});

test('RS3 quote counts omit Spirit Shards and quote caching preserves their saved price', () => {
  const holdings = [holding(12183, 'Spirit shards', 20, 10, 3, true)];
  const market = {
    itemTrades: { 12183: [trade(25, now)] },
    valuations: { 12183: { unit: 20, time: now - 50, method: 'Manual' } },
  };
  assert.deepEqual(marketQuoteCounts(holdings, [], market, now), {
    quoted: 0,
    tracked: 0,
  });
  assert.equal(
    marketWithFallbacks(
      { 12183: [trade(25, now)] },
      market,
      new Set([12183]),
      now,
      'rs3',
    ).valuations[12183].unit,
    25,
  );
  assert.deepEqual(
    marketWithFallbacks(
      { 12183: [trade(25, now)] },
      market,
      new Set([12183]),
      now,
      'rs3',
    ).itemTrades,
    {},
  );
});

test('older backups keep eligible holdings and archive the retired manual balances', () => {
  const legacy = readPortfolio(
    [
      { name: 'Green partyhat', unit: 4000, quantity: 2, category: 0 },
      { name: 'Banked cash', unit: 1, quantity: 500, category: 3 },
      { name: 'Coin pouch', unit: 1, quantity: 300, category: 3 },
      { name: 'Investments', unit: 9000, quantity: 1, category: 4 },
    ],
    [{ name: 'GE trading capital', unit: 9999, quantity: 1, category: 5 }],
  );
  assert.deepEqual(legacy.holdings, [
    holding(1044, 'Green partyhat', 4000, 2, 0),
    holding(995, 'Coins', 1, 800, 3),
  ]);
  assert.equal(legacy.legacyInvestmentGP, 9000);
  assert.deepEqual(legacy.balances, [
    { name: 'GE trading capital', category: 5, unit: 9999, quantity: 1 },
  ]);
  assert.equal(portfolioValues(legacy.holdings, 0).total, 8800);
});

test('backups allow separate Owned and Invested positions and reject invalid items or totals', () => {
  const entry = holding(1042, 'Blue partyhat', 4000, 1);
  assert.equal(
    readPortfolio([entry, { ...entry, category: INVESTMENTS }]).holdings.length,
    2,
  );
  assert.throws(() => readPortfolio([entry, entry]), /Duplicate tracked item/);
  assert.throws(
    () => readPortfolio([{ name: 'Unknown item', unit: 1, quantity: 1 }]),
    /RuneScape item ID/,
  );
  assert.throws(
    () =>
      readPortfolio([
        { ...entry, unit: Number.MAX_SAFE_INTEGER },
        holding(536, 'Dragon bones', 1, 1),
      ]),
    /Total too large/,
  );
  const flip = {
    id: 4151,
    name: 'Abyssal whip',
    quantity: 2,
    buy: 7000,
    target: 8000,
  };
  assert.deepEqual(readFlips([flip]), [flip]);
  assert.throws(() => readFlips([flip, flip]), /duplicate active flip/);
  assert.throws(() => readFlips([{ ...flip, id: 995 }]), /Invalid/);
  assert.throws(() => readFlips([{ ...flip, quantity: -1 }]), /nonnegative/);
});
