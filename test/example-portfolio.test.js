import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { validatePortfolioData } from '../src/storage/portfolio-store.js';
import { saleAmounts, saleValues } from '../src/domain/portfolio.js';

const examples = JSON.parse(
  readFileSync(new URL('../public/example-portfolio.json', import.meta.url)),
).portfolios;

for (const game of ['rs3', 'osrs'])
  test(`${game} example includes cash and valid profitable, loss-making and direct sales`, () => {
    const portfolio = validatePortfolioData(examples[game], game);
    assert(portfolio.holdings.find((item) => item.id === 995).quantity > 0);
    assert(portfolio.sales.length >= 3);
    assert(portfolio.sales.some((sale) => saleValues(sale).profit > 0));
    assert(portfolio.sales.some((sale) => saleValues(sale).profit < 0));
    assert(portfolio.sales.some((sale) => sale.channel === 'direct'));
    for (const sale of portfolio.sales)
      assert.equal(sale.tax, saleAmounts({ ...sale, game }).tax);
  });

for (const game of ['rs3', 'osrs'])
  test(`${game} example includes chronological daily snapshots for a useful graph`, () => {
    const { history } = validatePortfolioData(examples[game], game);
    assert(history.length >= 7);
    assert(new Set(history.map((entry) => entry.value)).size > 1);
    history.forEach((entry, index) => {
      assert(Number.isSafeInteger(entry.value) && entry.value > 0);
      if (index)
        assert.equal(
          Date.parse(entry.date) - Date.parse(history[index - 1].date),
          86400000,
        );
    });
  });
