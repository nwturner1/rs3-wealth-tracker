const ITEM_CATALOG_CACHE_MS = 60 * 60 * 1000;

export function createMarketData({ game, load, save, gameKey }) {
  let catalog = load(gameKey('item-catalog'), null),
    catalogRequest = null;
  async function wiki(path) {
    const r = await fetch(
      'https://prices.runescape.wiki/api/v2/' + game.market + path,
      {
        headers: {
          Accept: 'application/json',
          'Api-User-Agent':
            'rs3-wealth-tracker - RS3/OSRS portfolio valuation (+https://github.com/nwturner1/rs3-wealth-tracker)',
        },
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
      },
    );
    if (!r.ok) throw Error('Wiki HTTP ' + r.status);
    return r.json();
  }
  async function itemCatalog() {
    if (
      catalog?.items?.length &&
      Date.now() - catalog.at < ITEM_CATALOG_CACHE_MS
    )
      return catalog.items;
    if (!catalogRequest)
      catalogRequest = (async () => {
        try {
          const items = await wiki('/mapping');
          if (!Array.isArray(items)) throw Error('Unexpected item catalog');
          catalog = {
            at: Date.now(),
            items: items
              .filter(
                (x) =>
                  Number.isSafeInteger(x.id) &&
                  x.id > 0 &&
                  x.id !== 995 &&
                  typeof x.name === 'string',
              )
              .map(({ id, name }) => ({ id, name })),
          };
          save(gameKey('item-catalog'), catalog);
          return catalog.items;
        } catch (e) {
          if (catalog?.items?.length) return catalog.items;
          throw e;
        } finally {
          catalogRequest = null;
        }
      })();
    return catalogRequest;
  }
  return { latest: () => wiki('/latest'), itemCatalog };
}
