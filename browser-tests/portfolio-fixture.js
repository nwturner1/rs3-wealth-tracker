// Legacy-shaped fixture access lets existing behavioral assertions target the
// new record. This helper is used only by tests, never by application code.
export function installPortfolioFixture() {
  if (window.testStorage) return;
  const key = 'rs3-wealth-portfolios';
  const fields = {
    holdings: 'holdings',
    flips: 'flips',
    balances: 'balances',
    'legacy-investment-gp': 'legacyInvestmentGP',
    history: 'history',
    sales: 'sales',
    prefs: 'prefs',
  };
  const target = (name) => {
    const match = /^(rs3|osrs)-(.+)$/.exec(name);
    return match && fields[match[2]] ? [match[1], fields[match[2]]] : null;
  };
  window.testStorage = {
    getItem(name) {
      const field = target(name),
        text = localStorage.getItem(key);
      if (!field || text === null) return localStorage.getItem(name);
      const portfolio = JSON.parse(text).portfolios[field[0]];
      return portfolio == null || portfolio[field[1]] === undefined
        ? null
        : JSON.stringify(portfolio[field[1]]);
    },
    setItem(name, value) {
      const field = target(name),
        text = localStorage.getItem(key);
      if (!field || text === null) return localStorage.setItem(name, value);
      const record = JSON.parse(text);
      record.portfolios[field[0]] ??= {
        holdings: [],
        flips: [],
        balances: [],
        legacyInvestmentGP: 0,
        history: [],
        sales: [],
        prefs: { percent: 1, minimum: 100, ids: [1044, 1057, 1050] },
      };
      record.portfolios[field[0]][field[1]] = JSON.parse(value);
      record.revision++;
      localStorage.setItem(key, JSON.stringify(record));
    },
    removeItem(name) {
      const field = target(name),
        text = localStorage.getItem(key);
      if (!field || text === null) return localStorage.removeItem(name);
      const record = JSON.parse(text);
      if (field[1] === 'holdings') record.portfolios[field[0]] = null;
      else if (record.portfolios[field[0]])
        delete record.portfolios[field[0]][field[1]];
      record.revision++;
      localStorage.setItem(key, JSON.stringify(record));
    },
  };
}
