import test from 'node:test';
import assert from 'node:assert/strict';
import { createItemSearch } from '../src/ui/components/item-search.js';

test('search uses the current portfolio after waiting for the catalog', async () => {
  const node = () => ({
    children: [],
    append(...children) {
      this.children.push(...children);
    },
    replaceChildren() {
      this.children = [];
    },
    setAttribute() {},
  });
  const elements = {
    itemSearch: {
      dataset: { view: 'holdings' },
      value: 'Hat',
      isConnected: true,
    },
    searchResults: node(),
    searchStatus: node(),
  };
  const document = { createElement: node };
  let portfolio = { holdings: [], flips: [] },
    ready;
  const catalog = new Promise((resolve) => {
    ready = resolve;
  });
  const { searchItems } = createItemSearch({
    $: (id) => elements[id],
    getState: () => portfolio,
    itemCatalog: () => catalog,
    addToInvestments: () => true,
    itemLabel: (item) => item.name,
    document,
  });
  const searching = searchItems('holdings');
  portfolio = { holdings: [{ id: 1044, category: 4 }], flips: [] };
  ready([{ id: 1044, name: 'Hat' }]);
  await searching;
  assert.equal(elements.searchResults.children[0].children[1].disabled, true);
});

test('Coins are excluded from searches even when present in a cached catalog', async () => {
  for (const view of ['holdings', 'flipping']) {
    const box = {
        replaceChildren() {},
        append() {
          assert.fail('Coins must not be shown');
        },
      },
      message = {};
    const elements = {
      itemSearch: { dataset: { view }, value: '995', isConnected: true },
      searchResults: box,
      searchStatus: message,
    };
    const { searchItems } = createItemSearch({
      $: (id) => elements[id],
      getState: () => ({ holdings: [], flips: [] }),
      itemCatalog: async () => [{ id: 995, name: 'Coins' }],
      addToInvestments: () => false,
    });
    await searchItems(view);
    assert.equal(message.textContent, 'No matching items.');
  }
});
