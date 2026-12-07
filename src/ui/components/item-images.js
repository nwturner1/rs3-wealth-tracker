import { trackerGame } from '../../domain/portfolio.js';

export function itemImageSource(id, game) {
  return id === 995
    ? './coins-10000.png'
    : 'https://secure.runescape.com/m=itemdb_' +
        game.iconMarket +
        '/obj_sprite.gif?id=' +
        id;
}

export function createItemImagePreloader({
  document = globalThis.document,
} = {}) {
  const requested = new Set();
  return (portfolios) => {
    for (const id of ['rs3', 'osrs']) {
      const portfolio = portfolios[id];
      if (!portfolio) continue;
      const game = trackerGame(id);
      for (const item of [
        ...(portfolio.holdings ?? []),
        ...(portfolio.flips ?? []),
        ...(portfolio.sales ?? []),
      ]) {
        const source = itemImageSource(item.id, game);
        if (requested.has(source)) continue;
        requested.add(source);
        const link = document.createElement('link');
        link.rel = 'preload';
        link.as = 'image';
        link.referrerPolicy = 'no-referrer';
        link.href = source;
        document.head.append(link);
      }
    }
  };
}
