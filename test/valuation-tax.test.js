import assert from 'node:assert/strict';
import test from 'node:test';
import * as p from '../src/domain/portfolio.js';

const now = 1_800_000_000;
const buy = (unit, age = 10) => ({
  unit,
  time: now - age,
  side: 'Instant buy',
});
const sell = (unit, age = 20) => ({
  unit,
  time: now - age,
  side: 'Instant sell',
});
const sale = (extra = {}) => ({
  saleId: 'sale',
  date: '2026-12-05T15:00:00Z',
  id: 1044,
  name: 'Hat',
  category: 4,
  quantity: 3,
  price: 199,
  cost: 100,
  ...extra,
});

test('fresh comparable quotes use a whole-GP midpoint without overflowing addition', () => {
  assert.equal(p.marketValuation([buy(121), sell(100)], now).unit, 110);
  assert.equal(
    p.marketValuation(
      [buy(Number.MAX_SAFE_INTEGER), sell(Number.MAX_SAFE_INTEGER - 2)],
      now,
    ).unit,
    Number.MAX_SAFE_INTEGER - 1,
  );
});

test('midpoint uses both latest sides regardless of spread, ordering or timestamp gap', () => {
  assert.equal(p.marketValuation([buy(300), sell(100)], now).unit, 200);
  assert.equal(p.marketValuation([buy(90), sell(100)], now).unit, 95);
  assert.equal(p.marketValuation([buy(120), sell(100, 1800)], now).unit, 110);
  assert.equal(
    p.marketValuation([buy(120), sell(100, 9 * 86400)], now).unit,
    110,
  );
  assert.equal(
    p.marketValuation([buy(120), sell(100, 9 * 86400)], now).status,
    'stale',
  );
  assert.equal(p.marketValuation([buy(120)], now).unit, 120);
  assert.equal(p.marketValuation([buy(120, 20), sell(100, 10)], now).unit, 110);
});

test('stale, missing and invalid quotes retain a valid saved price and disclose quality', () => {
  const fallback = { unit: 150, time: now - 9 * 86400, method: 'Midpoint' };
  for (const quotes of [[], [buy(0)], [buy(-1)], [buy(100, -1000)]]) {
    const value = p.marketValuation(quotes, now, fallback);
    assert.equal(value.unit, 150);
    assert.notEqual(value.status, 'fresh');
  }
  assert.equal(
    p.marketValuation([buy(100, 9 * 86400)], now, fallback).unit,
    100,
  );
  assert.equal(p.marketValuation([buy(100, 9 * 86400)], now).status, 'stale');
  assert.equal(p.marketValuation([], now, { unit: 0 }).unit, null);
  assert.equal(p.marketValuation([], now).status, 'unavailable');
});

test('automatic updates preserve manual overrides and unpriced holdings are explicit', () => {
  const items = [
    { id: 1, name: 'Auto', unit: 90, quantity: 2, automatic: true },
    { id: 2, name: 'Manual', unit: 77, quantity: 2, automatic: false },
  ];
  const updates = p.holdingPriceUpdates(
    items,
    { 1: [buy(120), sell(100)], 2: [buy(120), sell(100)] },
    now,
  );
  assert.equal(updates[0].unit, 110);
  assert.equal(updates[1], undefined);
  const restored = p.readPortfolio([
    { id: 1, name: 'Unknown', unit: null, quantity: 2, automatic: true },
  ]);
  assert.equal(restored.holdings[0].unit, null);
  assert.equal(
    p.readPortfolio([
      { id: 1, name: 'Legacy unknown', unit: 0, quantity: 2, automatic: true },
    ]).holdings[0].unit,
    null,
  );
  assert.equal(
    p.readPortfolio([
      { id: 2, name: 'Manual zero', unit: 0, quantity: 2, automatic: false },
    ]).holdings[0].unit,
    0,
  );
});

test('trading capital retains a shared last-known item price after a missing-price refresh', () => {
  const initial = p.marketWithFallbacks(
    { 1: [buy(120), sell(100)] },
    null,
    [1],
    now,
  );
  const missing = p.marketWithFallbacks({}, initial, [1], now + 100);
  assert.equal(
    p.tradingCapital([{ id: 1, quantity: 3 }], missing, now + 100),
    330,
  );
  assert.equal(
    p.marketValuation([], now + 100, missing.valuations[1]).unit,
    110,
  );
});

test('GE tax floors per item before multiplying and both games exempt prices below 50 GP', () => {
  for (const game of ['rs3', 'osrs']) {
    assert.deepEqual(
      p.saleAmounts({ game, id: 1044, price: 99, quantity: 3 }),
      { gross: 297, tax: 3, net: 294 },
    );
    assert.equal(
      p.saleAmounts({ game, id: 1044, price: 49, quantity: 1000 }).tax,
      0,
    );
    assert.equal(
      p.saleAmounts({ game, id: 1044, price: 50, quantity: 2 }).tax,
      2,
    );
    assert.equal(
      p.saleAmounts({ game, id: 1044, price: 0, quantity: 1 }).net,
      0,
    );
  }
});

test('OSRS tax caps per item while RS3 tax is uncapped; direct trades are tax-free', () => {
  assert.equal(
    p.saleAmounts({ game: 'osrs', id: 1044, price: 1_000_000_000, quantity: 2 })
      .tax,
    10_000_000,
  );
  assert.equal(
    p.saleAmounts({ game: 'rs3', id: 1044, price: 1_000_000_000, quantity: 2 })
      .tax,
    40_000_000,
  );
  assert.equal(
    p.saleAmounts({
      game: 'rs3',
      id: 1044,
      price: 1000,
      quantity: 2,
      channel: 'direct',
    }).tax,
    0,
  );
  assert.equal(
    p.saleAmounts({
      game: 'rs3',
      id: 1044,
      price: Number.MAX_SAFE_INTEGER,
      quantity: 1,
    }).tax,
    Number(BigInt(Number.MAX_SAFE_INTEGER) / 50n),
  );
});

test('game-specific exemptions use item IDs, including bonds, all energy doses and teleport tablets', () => {
  assert.equal(
    p.saleAmounts({ game: 'rs3', id: 29492, price: 100_000_000, quantity: 2 })
      .tax,
    0,
  );
  for (const id of [
    13190, 952, 3008, 3010, 3012, 3014, 3853, 2552, 28790, 28824, 8011, 558,
  ]) {
    assert.equal(
      p.saleAmounts({ game: 'osrs', id, price: 1000, quantity: 2 }).tax,
      0,
      String(id),
    );
  }
  assert.equal(
    p.saleAmounts({ game: 'rs3', id: 952, price: 1000, quantity: 2 }).tax,
    40,
  );
  assert.equal(
    p.saleAmounts({ game: 'osrs', id: 1044, price: 1000, quantity: 2 }).tax,
    40,
  );
});

test('tax calculations reject invalid quantities, amounts, channels and overflow', () => {
  assert.equal(typeof p.saleAmounts, 'function');
  for (const patch of [
    { price: -1 },
    { price: 1.5 },
    { quantity: 0 },
    { quantity: 1.5 },
    { channel: 'unknown' },
    { price: Number.MAX_SAFE_INTEGER, quantity: 2 },
  ]) {
    assert.throws(() =>
      p.saleAmounts({
        game: 'rs3',
        id: 1044,
        price: 100,
        quantity: 1,
        ...patch,
      }),
    );
  }
});

test('new sales use recorded net proceeds while legacy records are unchanged', () => {
  const legacy = sale(),
    taxed = sale({ saleId: 'taxed', tax: 9, channel: 'ge' });
  assert.deepEqual(p.readSales([legacy]), [legacy]);
  assert.equal(p.saleValues(legacy).proceeds, 597);
  assert.equal(p.saleValues(taxed).proceeds, 588);
  assert.equal(p.saleValues(taxed).profit, 288);
  assert.equal(p.saleValues(taxed).roi, 96);
  assert.deepEqual(p.readSales(JSON.parse(JSON.stringify([taxed]))), [taxed]);
  assert.equal(p.salesSummary([legacy, taxed]).proceeds, 1185);
  for (const patch of [
    { tax: -1, channel: 'ge' },
    { tax: 598, channel: 'ge' },
    { tax: 1, channel: 'direct' },
    { tax: 1.5, channel: 'ge' },
    { tax: 1 },
    { channel: 'ge' },
  ])
    assert.throws(() => p.readSales([sale(patch)]));
});
