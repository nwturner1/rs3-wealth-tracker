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
