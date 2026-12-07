import assert from 'node:assert/strict';
import test from 'node:test';
import { createPortfolioActions } from '../src/application/portfolio-actions.js';

const hat = {
  id: 1044,
  name: 'Hat',
  category: 4,
  quantity: 3,
  unit: 100,
  cost: 80,
  automatic: false,
};

test('Coins cannot be added, removed or moved through portfolio actions', () => {
  const data = {
    holdings: [
      {
        id: 995,
        name: 'Coins',
        category: 3,
        quantity: 10,
        unit: 1,
        automatic: false,
      },
    ],
    flips: [],
    sales: [],
  };
  const actions = createPortfolioActions({
    game: { id: 'rs3' },
    getPortfolio: () => data,
    getMarket: () => null,
    commit() {
      assert.fail('Unexpected commit');
    },
  });
  assert.throws(
    () => actions.addItem({ id: 995, name: 'Coins' }, true),
    /Coins/,
  );
  assert.throws(() => actions.removeItem(0), /Coins/);
  assert.throws(() => actions.moveHolding(0), /Coins/);
  assert.equal(actions.undoHistory.length, 0);
});

test('portfolio actions have no DOM dependency and commit before recording undo', () => {
  let data = { holdings: [hat], flips: [], sales: [] },
    fail = true;
  const actions = createPortfolioActions({
    game: { id: 'rs3' },
    getPortfolio: () => data,
    getMarket: () => null,
    commit(changes) {
      if (fail) throw Error('Storage full');
      data = { ...data, ...changes };
    },
  });
  assert.throws(() => actions.removeItem(0), /Storage full/);
  assert.equal(data.holdings[0], hat);
  assert.equal(actions.undoHistory.length, 0);
  fail = false;
  actions.removeItem(0);
  assert.equal(data.holdings.length, 0);
  assert.equal(actions.undoHistory.length, 1);
  fail = true;
  assert.throws(() => actions.undoRemove(), /Storage full/);
  assert.equal(actions.undoHistory.length, 1);
  fail = false;
  actions.undoRemove();
  assert.equal(data.holdings[0].id, hat.id);
  assert.equal(actions.undoHistory.length, 0);
});

test('flip undo survives a failed commit and reorder preserves unrelated portfolio data', () => {
  let data = {
      holdings: [hat],
      flips: [
        { id: 1, name: 'First', quantity: 1 },
        { id: 2, name: 'Second', quantity: 2 },
      ],
      sales: [],
    },
    fail = false;
  const actions = createPortfolioActions({
    game: { id: 'rs3' },
    getPortfolio: () => data,
    getMarket: () => null,
    commit(changes) {
      if (fail) throw Error('Storage full');
      data = { ...data, ...changes };
    },
  });
  actions.reorderItems('flip', 0, 1);
  assert.deepEqual(
    data.flips.map((item) => item.id),
    [2, 1],
  );
  assert.equal(data.holdings[0], hat);
  actions.removeFlip(0);
  fail = true;
  assert.throws(() => actions.undoFlipRemove(), /Storage full/);
  assert.equal(actions.removedFlip.item.id, 2);
  fail = false;
  actions.undoFlipRemove();
  assert.deepEqual(
    data.flips.map((item) => item.id),
    [2, 1],
  );
  assert.equal(actions.removedFlip, null);
});
