import { withPortfolioSnapshot } from '../storage/portfolio-store.js';

export function createPortfolioPersistence({
  store,
  game,
  getPortfolio,
  getMarket,
  publish,
}) {
  return function persistPortfolio(
    changes = {},
    quotes = getMarket(),
    includeHistory = true,
  ) {
    const proposal = { ...getPortfolio(), ...changes };
    const next = store.commit({
      [game.id]: includeHistory
        ? withPortfolioSnapshot(proposal, quotes, new Date(), game.id)
        : proposal,
    }).portfolios[game.id];
    publish(next);
    return next;
  };
}
