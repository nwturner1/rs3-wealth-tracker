import assert from 'node:assert/strict';
import test from 'node:test';
import { createMarketData } from '../src/application/market-data.js';

test('catalog cache is reused before one hour and refreshed at one hour', async () => {
  const previousFetch = globalThis.fetch;
  const previousNow = Date.now;
  const cachedItems = [{ id: 1, name: 'Cached item' }];
  const fetchedItems = [{ id: 2, name: 'Fetched item' }];
  const cachedCatalog = {
    at: 1_700_000_000_000,
    items: cachedItems,
  };
  let now = cachedCatalog.at + 3_599_999;
  let requests = 0;
  const saved = [];

  Date.now = () => now;
  globalThis.fetch = async () => {
    requests++;
    return { ok: true, json: async () => fetchedItems };
  };

  try {
    const marketData = createMarketData({
      game: { market: 'rs' },
      load: () => cachedCatalog,
      save: (key, value) => saved.push({ key, value }),
      gameKey: (key) => 'rs3-' + key,
    });

    assert.deepEqual(await marketData.itemCatalog(), cachedItems);
    assert.equal(requests, 0);

    now++;
    assert.deepEqual(await marketData.itemCatalog(), fetchedItems);
    assert.equal(requests, 1);
    assert.equal(saved[0].value.at, now);
  } finally {
    globalThis.fetch = previousFetch;
    Date.now = previousNow;
  }
});
