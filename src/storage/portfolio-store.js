import {
  cachedTrades,
  defaultCoins,
  hasHolding,
  holdingsValue,
  itemValuation,
  readFlips,
  readPortfolio,
  readSales,
  tradingCapital,
} from '../domain/portfolio.js';

export const PORTFOLIO_KEY = 'rs3-wealth-portfolios';
export const portfolioDefaults = {
  holdings: [defaultCoins()],
  flips: [],
  balances: [],
  legacyInvestmentGP: 0,
  history: [],
  sales: [],
  prefs: { percent: 1, minimum: 100, ids: [1044, 1057, 1050] },
};
const games = ['rs3', 'osrs'];
const fields = {
  holdings: 'holdings',
  flips: 'flips',
  balances: 'balances',
  legacyInvestmentGP: 'legacy-investment-gp',
  history: 'history',
  sales: 'sales',
  prefs: 'prefs',
};
const copy = (value) => JSON.parse(JSON.stringify(value));

export function validatePortfolioData(value, id, quotes = null) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error('Invalid portfolio');
  const restored = readPortfolio(
    value.holdings,
    value.balances ?? [],
    value.legacyInvestmentGP ?? 0,
    id,
  );
  if (!hasHolding(restored.holdings, 995, false))
    restored.holdings.push(defaultCoins());
  const flips = readFlips(value.flips ?? []);
  if (
    !Number.isSafeInteger(
      holdingsValue(restored.holdings) +
        tradingCapital(flips, quotes, undefined, id),
    )
  )
    throw Error('Total too large');
  const history = Array.isArray(value.history)
    ? value.history
        .filter(
          (entry) =>
            entry &&
            /^\d{4}-\d{2}-\d{2}$/.test(entry.date) &&
            Number.isSafeInteger(entry.value) &&
            entry.value >= 0,
        )
        .slice(-730)
    : [];
  const prefs = value.prefs ?? portfolioDefaults.prefs;
  if (!prefs || typeof prefs !== 'object' || Array.isArray(prefs))
    throw Error('Invalid portfolio preferences');
  return copy({
    ...restored,
    flips,
    history,
    sales: readSales(value.sales ?? []),
    prefs,
  });
}

export function withPortfolioSnapshot(
  portfolio,
  quotes,
  date = new Date(),
  game = 'rs3',
) {
  if (
    portfolio.holdings.some(
      (item) => item.quantity > 0 && item.unit === null,
    ) ||
    portfolio.flips.some(
      (item) =>
        item.quantity > 0 &&
        itemValuation(
          item.id,
          cachedTrades(item.id, quotes, game),
          date.getTime() / 1000,
          quotes?.valuations?.[item.id],
          game,
        ).unit === null,
    )
  )
    return portfolio;
  if (
    !portfolio.holdings.length &&
    !portfolio.flips.length &&
    !portfolio.history.length
  )
    return portfolio;
  const value =
    holdingsValue(portfolio.holdings) +
    tradingCapital(portfolio.flips, quotes, undefined, game);
  if (!Number.isSafeInteger(value)) throw Error('Total too large');
  const key = [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
  return {
    ...portfolio,
    history: portfolio.history
      .filter((entry) => entry.date !== key)
      .concat({ date: key, value })
      .slice(-730),
  };
}

export function createPortfolioStore({
  storage = globalThis.localStorage,
  canWrite = () => true,
  validate = validatePortfolioData,
} = {}) {
  let raw = storage.getItem(PORTFOLIO_KEY);
  let record;
  let needsMigration = false;
  const validated = (portfolios) => {
    if (
      !portfolios ||
      typeof portfolios !== 'object' ||
      Array.isArray(portfolios) ||
      Object.keys(portfolios).some((id) => !games.includes(id))
    )
      throw Error('Invalid portfolios');
    return Object.fromEntries(
      games.map((id) => [
        id,
        portfolios[id] == null ? null : validate(portfolios[id], id),
      ]),
    );
  };
  if (raw !== null) {
    const saved = JSON.parse(raw);
    if (saved?.version !== 1)
      throw Error('Unsupported portfolio storage version');
    if (!Number.isSafeInteger(saved.revision) || saved.revision < 0)
      throw Error('Invalid portfolio revision');
    record = {
      version: 1,
      revision: saved.revision,
      portfolios: validated(saved.portfolios),
    };
    needsMigration =
      JSON.stringify(record.portfolios) !== JSON.stringify(saved.portfolios);
  } else {
    const portfolios = {};
    for (const id of games) {
      if (storage.getItem(id + '-holdings') === null) {
        portfolios[id] = null;
        continue;
      }
      portfolios[id] = Object.fromEntries(
        Object.entries(fields).map(([field, key]) => {
          const text = storage.getItem(id + '-' + key);
          return [
            field,
            text === null ? portfolioDefaults[field] : JSON.parse(text),
          ];
        }),
      );
    }
    record = { version: 1, revision: 0, portfolios: validated(portfolios) };
  }
  function commit(changes) {
    if (!canWrite())
      throw Error(
        'Another tracker window is editing this data. Close it and reload this window.',
      );
    if (storage.getItem(PORTFOLIO_KEY) !== raw)
      throw Error(
        'Portfolio changed in another window. Reload before editing.',
      );
    if (!changes || Object.keys(changes).some((id) => !games.includes(id)))
      throw Error('Invalid portfolio changes');
    const next = {
      version: 1,
      revision: record.revision + 1,
      portfolios: validated({ ...record.portfolios, ...changes }),
    };
    if (!Number.isSafeInteger(next.revision))
      throw Error('Portfolio revision is too large');
    if (
      raw !== null &&
      !needsMigration &&
      JSON.stringify(next.portfolios) === JSON.stringify(record.portfolios)
    )
      return copy(record);
    const text = JSON.stringify(next);
    storage.setItem(PORTFOLIO_KEY, text);
    raw = text;
    record = next;
    needsMigration = false;
    return copy(record);
  }
  return {
    read: () => copy(record),
    commit,
    migrate() {
      if (
        needsMigration ||
        (raw === null && games.some((id) => record.portfolios[id] !== null))
      )
        return commit({});
      return copy(record);
    },
  };
}

// Keep one writable tracker document per origin. This avoids a non-atomic
// localStorage read/check/write lease while retaining synchronous commits.
export async function acquirePortfolioWriter(
  locks = globalThis.navigator?.locks,
) {
  const readonly = { writable: false, release: async () => {} };
  if (!locks?.request) return readonly;
  let ready, unlock, finished;
  const acquired = new Promise((resolve) => {
    ready = resolve;
  });
  const held = new Promise((resolve) => {
    unlock = resolve;
  });
  try {
    finished = locks.request(
      'rs3-wealth-portfolio-writer',
      { mode: 'exclusive', ifAvailable: true },
      (lock) => {
        if (!lock) {
          ready(readonly);
          return;
        }
        const owner = {
          writable: true,
          async release() {
            owner.writable = false;
            unlock();
            await finished;
          },
        };
        ready(owner);
        return held;
      },
    );
    finished.catch(() => ready(readonly));
  } catch {
    return readonly;
  }
  return acquired;
}
