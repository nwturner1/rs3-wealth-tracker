import { createPortfolioActions } from '../src/application/portfolio-actions.js';
import { createPortfolioPersistence } from '../src/application/portfolio-persistence.js';
import { createPortfolioHandlers } from '../src/ui/portfolio-handlers.js';
import { createHoldingsView } from '../src/ui/views/holdings.js';
import { createHistoryView } from '../src/ui/views/history.js';
import { createItemRows } from '../src/ui/components/item-rows.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import * as portfolio from '../src/domain/portfolio.js';
import {
  createPortfolioStore,
  PORTFOLIO_KEY,
  validatePortfolioData,
  withPortfolioSnapshot,
} from '../src/storage/portfolio-store.js';

const hat = (extra = {}) => ({
  id: 1044,
  name: 'Hat',
  category: 4,
  quantity: 3,
  unit: 100,
  automatic: false,
  ...extra,
});
const coins = (quantity) => ({
  id: 995,
  name: 'Coins',
  category: 3,
  quantity,
  unit: 1,
  automatic: false,
});

function setup(items = [hat()], answers = ['120']) {
  const elements = {
    undoRemove: { hidden: true },
    exampleNotice: {},
    salesFrom: { value: '' },
    salesTo: { value: '' },
    salesFromText: {},
    salesToText: {},
    clearSalesFilter: {},
    salesRange: { value: 'all' },
    salesRangeStatus: {},
    salesDateLabel: {},
    salesDateFilter: { hidden: true },
  };
  const storage = new Map(),
    inputs = new Map(),
    messages = [],
    prompts = [];
  const context = {
    ...portfolio,
    holdings: structuredClone(items),
    flips: [],
    balances: [],
    legacyInvestmentGP: 0,
    history: [],
    sales: [],
    prefs: {},
    removedHistory: [],
    removedFlip: null,
    crypto,
    market: {},
    game: { id: 'rs3' },
    usingExample: false,
    $: (id) => elements[id],
    gp: (value) => Math.round(value).toLocaleString('en-US'),
    total: (hs = context.holdings) => portfolio.holdingsValue(hs),
    gameKey: (key, id = 'rs3') => id + '-' + key,
    save: (key, value) => storage.set(key, JSON.stringify(value)),
    load: (key, fallback) =>
      storage.has(key) ? JSON.parse(storage.get(key)) : fallback,
    localStorage: { getItem: (key) => storage.get(key) ?? null },
    status: (message) => messages.push(message),
    prompt: (message) => {
      prompts.push(message);
      return answers.shift() ?? null;
    },
    snapshot() {},
    queueBackup() {},
    render() {},
    renderTrades() {},
    renderMarketSummary() {},
    searchItems() {},
    showHoldingGroup() {},
    document: { querySelector: (selector) => inputs.get(selector) },
    renderEditor() {
      inputs.clear();
      context.holdings.forEach((h, i) => {
        inputs.set(`[data-q="${i}"]`, { value: String(h.quantity) });
        inputs.set(`[data-u="${i}"]`, { value: String(h.unit) });
        inputs.set(`[data-a="${i}"]`, { checked: h.automatic });
        inputs.set(`[data-c="${i}"]`, {
          value: h.cost == null ? '' : String(h.cost),
        });
      });
    },
  };
  context.currentPortfolio = () =>
    Object.fromEntries(
      [
        'holdings',
        'flips',
        'balances',
        'legacyInvestmentGP',
        'history',
        'sales',
        'prefs',
      ].map((key) => [key, context[key]]),
    );
  const initial = JSON.stringify({
    version: 1,
    revision: 0,
    portfolios: { rs3: context.currentPortfolio(), osrs: null },
  });
  context.localStorage.getItem = (key) =>
    storage.get(key) ?? (key === PORTFOLIO_KEY ? initial : null);
  context.portfolioStore = createPortfolioStore({
    storage: {
      getItem: context.localStorage.getItem,
      setItem: (key, text) => context.save(key, JSON.parse(text)),
    },
  });
  Object.assign(context, context.portfolioStore.read().portfolios.rs3);
  context.persistPortfolio = createPortfolioPersistence({
    store: context.portfolioStore,
    game: context.game,
    getPortfolio: context.currentPortfolio,
    getMarket: () => context.market,
    publish: (next) => Object.assign(context, next),
  });
  const actions = createPortfolioActions({
    game: context.game,
    getPortfolio: context.currentPortfolio,
    getMarket: () => context.market,
    commit: (changes) => context.persistPortfolio(changes),
  });
  const handlers = createPortfolioHandlers({
    ...context,
    actions,
    changed: () => context.queueBackup(),
    renderEditor: () => context.renderEditor(),
    renderFlips() {},
  });
  Object.assign(context, handlers, {
    editedHoldings: actions.editedHoldings,
    replacePortfolio(data) {
      Object.assign(context, data, { sales: data.sales ?? [] });
      actions.resetUndo();
      elements.undoRemove.hidden = true;
    },
  });
  Object.defineProperty(context, 'removedHistory', {
    get: () => actions.undoHistory,
  });
  elements.undoRemove.onclick = handlers.undoRemove;
  const holdingView = createHoldingsView({
    ...context,
    getState: () => ({ ...context, failedRefreshAt: null }),
  });
  context.editorPriceDetail = holdingView.editorPriceDetail;
  const recordSale = context.sellHolding;
  context.sellHolding = (index, quantity = null) =>
    recordSale(index, quantity, answers.shift() ?? null);
  context.renderEditor();
  return {
    context,
    storage,
    inputs,
    messages,
    prompts,
    elements,
    undo: () => elements.undoRemove.onclick(),
  };
}

test('adding a holding works with optional cost, including zero', () => {
  const { context: c, storage } = setup([]);
  c.addItem({ id: 1044, name: 'Hat' }, true, 0);
  assert.equal(c.holdings.length, 2);
  assert.equal(c.holdings[0].cost, 0);
  c.addItem({ id: 1050, name: 'Santa' }, false);
  assert.equal(c.holdings.length, 3);
  assert.equal(
    JSON.parse(storage.get(PORTFOLIO_KEY)).portfolios.rs3.holdings.length,
    3,
  );
});

test('storage failure preserves a sale proposal, undo stack and backup queue, and undo can retry', () => {
  const {
    context: c,
    storage,
    undo,
  } = setup([hat(), coins(50)], ['120', '120']);
  const write = c.save;
  let queued = 0;
  c.queueBackup = () => {
    queued++;
  };
  const before = JSON.stringify(c.currentPortfolio());
  c.save = () => {
    throw Error('Storage full');
  };
  assert.equal(c.sellHolding(0), false);
  assert.equal(JSON.stringify(c.currentPortfolio()), before);
  assert.equal(c.removedHistory.length, 0);
  assert.equal(storage.size, 0);
  assert.equal(queued, 0);
  c.save = write;
  assert.equal(c.sellHolding(0), true);
  const sold = JSON.stringify(c.currentPortfolio()),
    undoState = JSON.stringify(c.removedHistory);
  const raw = storage.get(PORTFOLIO_KEY);
  queued = 0;
  c.save = () => {
    throw Error('Storage full');
  };
  undo();
  assert.equal(JSON.stringify(c.currentPortfolio()), sold);
  assert.equal(JSON.stringify(c.removedHistory), undoState);
  assert.equal(storage.get(PORTFOLIO_KEY), raw);
  assert.equal(queued, 0);
  c.save = write;
  undo();
  assert.equal(c.holdings.find((item) => item.id === 1044).quantity, 3);
  assert.equal(c.holdings.find((item) => item.id === 995).quantity, 50);
  assert.equal(c.removedHistory.length, 0);
});

test('failed add and remove operations leave holdings and undo untouched', () => {
  const { context: c, storage } = setup();
  const before = JSON.stringify(c.holdings);
  c.save = () => {
    throw Error('Storage full');
  };
  c.addItem({ id: 1050, name: 'Santa' }, false);
  c.removeItem(0);
  assert.equal(JSON.stringify(c.holdings), before);
  assert.equal(c.removedHistory.length, 0);
  assert.equal(storage.size, 0);
});

test('selling a full saved stack credits existing cash immediately and persists both', () => {
  const {
    context: c,
    inputs,
    storage,
    elements,
    messages,
    prompts,
  } = setup([hat({ cost: 80 }), coins(50)]);
  c.holdings[0].quantity = 4;
  c.sellHolding(0);
  assert.equal(c.holdings.length, 1);
  assert.equal(c.holdings[0].quantity, 522);
  assert.equal(portfolio.portfolioValues(c.holdings, 0).cash, 522);
  assert.equal(
    JSON.parse(storage.get(PORTFOLIO_KEY)).portfolios.rs3.holdings[0].quantity,
    522,
  );
  assert.equal(elements.undoRemove.hidden, false);
  assert.equal(c.sales[0].cost, 80);
  assert.match(messages.at(-1), /152 GP profit/);
  assert.equal(c.sales[0].tax, 8);
});

test('partial sales retain unsold quantity and undo removes exactly the proceeds', () => {
  const { context: c, undo } = setup([hat({ cost: 80 }), coins(50)]);
  c.sellHolding(0, 2);
  assert.equal(c.holdings.find((h) => h.id === 1044).quantity, 1);
  assert.equal(c.holdings.find((h) => h.id === 995).quantity, 286);
  undo();
  assert.equal(c.holdings.find((h) => h.id === 1044).quantity, 3);
  assert.equal(c.holdings.find((h) => h.id === 995).quantity, 50);
});

test('consecutive sales and removals undo individually in reverse order', () => {
  const {
    context: c,
    undo,
    elements,
  } = setup(
    [
      hat(),
      hat({ id: 1050, name: 'Santa', category: 0, quantity: 2 }),
      coins(50),
    ],
    ['120', '200'],
  );
  c.sellHolding(0);
  c.sellHolding(0);
  assert.equal(c.holdings.find((h) => h.id === 995).quantity, 796);
  undo();
  assert.equal(c.holdings.find((h) => h.id === 1050).quantity, 2);
  assert.equal(c.holdings.find((h) => h.id === 995).quantity, 404);
  assert.equal(elements.undoRemove.hidden, false);
  c.removeItem(c.holdings.findIndex((h) => h.id === 1050));
  undo();
  undo();
  assert.equal(c.holdings[0].id, 1044);
  assert.equal(c.holdings.find((h) => h.id === 995).quantity, 50);
  assert.equal(elements.undoRemove.hidden, true);
});

test('sale undo restores the default Coins balance and leaves legacy balances intact', () => {
  const { context: c, undo } = setup();
  c.balances = [
    { name: 'GE trading capital', category: 5, quantity: 1, unit: 90 },
  ];
  c.sellHolding(0);
  assert.equal(c.total(), 354);
  undo();
  assert.equal(c.holdings.length, 2);
  assert.equal(c.holdings[0].id, 1044);
  assert.equal(c.holdings.find((item) => item.id === 995).quantity, 0);
  assert.equal(c.balances[0].unit, 90);
});

test('cancelled, invalid and overflowing sales leave the portfolio unchanged', () => {
  for (const answer of [
    null,
    '',
    'abc',
    '-1',
    '1.5',
    '9007199254740992',
    '9007199254740991',
  ]) {
    const { context: c, storage, elements } = setup([hat()], [answer]);
    c.sellHolding(0);
    assert.equal(c.holdings.length, 2, String(answer));
    assert.equal(c.holdings[0].quantity, 3);
    assert.equal(storage.size, 0);
    assert.equal(elements.undoRemove.hidden, true);
  }
  for (const quantity of [0, -1, 4, 1.5]) {
    const { context: c, storage } = setup();
    c.sellHolding(0, quantity);
    assert.equal(c.holdings[0].quantity, 3);
    assert.equal(storage.size, 0);
  }
});

test('zero-price sales work but zero-quantity holdings cannot be sold', () => {
  const { context: c, undo } = setup([hat()], ['0']);
  c.sellHolding(0);
  assert.deepEqual(c.holdings, [coins(0)]);
  undo();
  assert.equal(c.holdings[0].quantity, 3);
  const empty = setup([hat({ quantity: 0 })]);
  empty.context.sellHolding(0);
  assert.equal(empty.storage.size, 0);
});

test('remove and undo preserve saved values and original order', () => {
  const { context: c, inputs, undo } = setup([hat(), hat({ id: 1050 })]);
  c.holdings[1].quantity = 7;
  c.removeItem(0);
  assert.equal(c.holdings[0].quantity, 7);
  c.holdings[0].unit = 200;
  undo();
  assert.equal(c.holdings[0].id, 1044);
  assert.equal(c.holdings[1].quantity, 7);
  assert.equal(c.holdings[1].unit, 200);
});

test('insufficient cash blocks undo without losing the sale record', () => {
  const { context: c, inputs, undo, elements } = setup();
  c.sellHolding(0);
  c.holdings[0].quantity = 1;
  undo();
  assert.equal(
    c.holdings.some((h) => h.id === 1044),
    false,
  );
  assert.equal(elements.undoRemove.hidden, false);
  c.holdings[0].quantity = 354;
  undo();
  assert.equal(c.holdings[0].id, 1044);
});

test('portfolio replacement clears all sale undo state', () => {
  const { context: c, undo, elements } = setup();
  c.sellHolding(0);
  c.replacePortfolio({
    holdings: [],
    flips: [],
    balances: [],
    legacyInvestmentGP: 0,
    history: [],
    prefs: {},
  });
  undo();
  assert.equal(c.holdings.length, 0);
  assert.equal(elements.undoRemove.hidden, true);
});

test('cost basis is editable and survives portfolio reload/import', () => {
  const { context: c, inputs } = setup();
  c.holdings[0].cost = 80;
  const edited = c.editedHoldings();
  assert.equal(edited[0].cost, 80);
  assert.equal(c.editorPriceDetail(edited[0]), 'Manual price');
  for (const cost of [0, 80]) {
    assert.equal(
      portfolio.readPortfolio(JSON.parse(JSON.stringify([hat({ cost })])))
        .holdings[0].cost,
      cost,
    );
  }
  for (const cost of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => portfolio.readPortfolio([hat({ cost })]));
  }
});

test('sales use Owned cash without merging into Invested coins', () => {
  const { context: c, undo } = setup([
    hat({ category: 0 }),
    coins(50),
    { ...coins(1000), category: 4 },
  ]);
  c.sellHolding(0);
  assert.equal(
    c.holdings.find((h) => h.id === 995 && h.category === 3).quantity,
    404,
  );
  assert.equal(
    c.holdings.find((h) => h.id === 995 && h.category === 4).quantity,
    1000,
  );
  undo();
  assert.equal(
    c.holdings.find((h) => h.id === 995 && h.category === 3).quantity,
    50,
  );
});

test('undo refuses duplicate restored holdings and overflowing totals without spending cash', () => {
  const duplicate = setup();
  duplicate.context.sellHolding(0);
  duplicate.context.holdings.push(hat());
  duplicate.context.renderEditor();
  duplicate.undo();
  assert.equal(
    duplicate.context.holdings.find((h) => h.id === 995).quantity,
    354,
  );
  assert.equal(duplicate.elements.undoRemove.hidden, false);
  const overflow = setup(
    [hat({ quantity: 1, unit: Number.MAX_SAFE_INTEGER })],
    ['0'],
  );
  overflow.context.sellHolding(0);
  overflow.context.holdings.find((item) => item.id === 995).quantity = 1;
  overflow.context.renderEditor();
  overflow.undo();
  assert.equal(overflow.context.holdings.length, 1);
  assert.equal(overflow.context.holdings[0].id, 995);
  assert.equal(overflow.elements.undoRemove.hidden, false);
});

test('saved holdings readers return detached copies without depending on permanent fields', () => {
  const { context: c } = setup([hat({ cost: 80 })]);
  c.document.querySelector = () => {
    throw Error('No permanent editor fields');
  };
  const copy = c.editedHoldings();
  copy[0].cost = null;
  copy[0].quantity = 0;
  assert.equal(c.holdings[0].cost, 80);
  assert.equal(c.holdings[0].quantity, 3);
});

// A minimal DOM adapter runs the production editor and its actual button handlers.
// Storage, editing, validation, and sale logic remain real; no browser dependency is required.
class Element {
  constructor(tag) {
    this.tag = tag;
    this.children = [];
    this.dataset = {};
    this.attributes = {};
  }
  setAttribute(key, value) {
    this.attributes[key] = value;
  }
  append(...children) {
    this.children.push(
      ...children.map((child) => {
        if (typeof child !== 'string') return child;
        const text = new Element('text');
        text.textContent = child;
        return text;
      }),
    );
  }
  addEventListener() {}
  focus() {}
  querySelector() {
    return null;
  }
  replaceChildren(...children) {
    this.children = children;
  }
  hasChildNodes() {
    return this.children.length > 0;
  }
  insertAdjacentHTML(_, html) {
    for (const match of html.matchAll(/<input\b([^>]*)>/g)) {
      const input = new Element('input');
      for (const [, key, value] of match[1].matchAll(/([\w-]+)="([^"]*)"/g))
        input.attributes[key] = value;
      input.value = input.attributes.value ?? '';
      input.checked = /\bchecked\b/.test(match[1]);
      this.append(input);
    }
  }
}
const descendants = (element) => [
  element,
  ...element.children.flatMap(descendants),
];

test('sales capture immutable cost and proceeds, persist, and undo only the matching sale', () => {
  const {
    context: c,
    storage,
    undo,
    inputs,
  } = setup([hat({ cost: 80 })], ['120', '50']);
  c.sellHolding(0, 1);
  assert.equal(c.sales.length, 1);
  const first = c.sales[0];
  assert.equal(first.quantity, 1);
  assert.equal(first.price, 120);
  assert.equal(first.cost, 80);
  assert.ok(Number.isFinite(Date.parse(first.date)));
  c.holdings[0].cost = 100;
  c.sellHolding(0);
  assert.equal(c.sales.length, 2);
  assert.equal(c.sales[0].cost, 80);
  assert.equal(c.sales[1].cost, 100);
  assert.equal(
    JSON.parse(storage.get(PORTFOLIO_KEY)).portfolios.rs3.sales.length,
    2,
  );
  undo();
  assert.equal(c.sales.length, 1);
  assert.equal(c.sales[0].saleId, first.saleId);
  assert.equal(
    JSON.parse(storage.get(PORTFOLIO_KEY)).portfolios.rs3.sales.length,
    1,
  );
  undo();
  assert.equal(c.sales.length, 0);
});

test('cancelled or rejected sales and failed undo do not change recorded history', () => {
  const cancelled = setup([hat()], [null]);
  cancelled.context.sellHolding(0);
  assert.equal(cancelled.context.sales.length, 0);
  const { context: c, inputs, undo } = setup();
  c.sellHolding(0);
  assert.equal(c.sales.length, 1);
  c.holdings[0].quantity = 0;
  undo();
  assert.equal(c.sales.length, 1);
});

const saleRecord = (extra = {}) => ({
  saleId: 'sale-1',
  date: '2026-12-05T15:00:00.000Z',
  id: 1044,
  name: 'Hat',
  category: 4,
  quantity: 2,
  price: 120,
  cost: 80,
  ...extra,
});

test('sales calculate ROI and weighted overall profit with explicit unknown and zero costs', () => {
  assert.equal(typeof portfolio.saleValues, 'function');
  assert.deepEqual(portfolio.saleValues(saleRecord()), {
    proceeds: 240,
    cost: 160,
    profit: 80,
    roi: 50,
  });
  assert.deepEqual(portfolio.saleValues(saleRecord({ cost: null })), {
    proceeds: 240,
    cost: null,
    profit: null,
    roi: null,
  });
  assert.deepEqual(portfolio.saleValues(saleRecord({ cost: 0 })), {
    proceeds: 240,
    cost: 0,
    profit: 240,
    roi: null,
  });
  const totals = portfolio.salesSummary([
    saleRecord(),
    saleRecord({ quantity: 1, price: 100, cost: 200 }),
    saleRecord({ price: 1000, cost: null }),
  ]);
  assert.equal(totals.proceeds, 2340);
  assert.equal(totals.profit, -20);
  assert.equal(totals.roi, (-20 / 360) * 100);
  assert.equal(
    portfolio.salesSummary([saleRecord({ cost: null })]).profit,
    null,
  );
  assert.equal(portfolio.salesSummary([]).roi, null);
});

test('sales validator preserves valid records and rejects malformed or duplicate sales', () => {
  assert.equal(typeof portfolio.readSales, 'function');
  assert.deepEqual(portfolio.readSales([saleRecord()]), [saleRecord()]);
  for (const patch of [
    { quantity: 0 },
    { quantity: 1.5 },
    { price: -1 },
    { price: Number.MAX_SAFE_INTEGER },
    { cost: -1 },
    { date: 'bad' },
    { saleId: '' },
  ]) {
    assert.throws(() => portfolio.readSales([saleRecord(patch)]));
  }
  assert.throws(() => portfolio.readSales([saleRecord(), saleRecord()]));
  assert.throws(() => portfolio.readSales({}));
});

test('sales survive backups and per-game reload; older portfolios restore an empty history', () => {
  const { context: c } = setup();
  c.savedPortfolio = (id) => c.portfolioStore.read().portfolios[id];
  c.storePortfolio = (data, id) => c.portfolioStore.commit({ [id]: data });
  c.validatePortfolio = (data, id) => validatePortfolioData(data, id, c.market);
  c.exportCurrent = c.currentPortfolio;
  c.sellHolding(0);
  const backup = JSON.parse(JSON.stringify(c.exportCurrent()));
  assert.equal(backup.sales.length, 1);
  const restored = c.validatePortfolio(backup, 'rs3');
  assert.equal(restored.sales[0].saleId, c.sales[0].saleId);
  c.storePortfolio(restored, 'rs3');
  c.storePortfolio(c.validatePortfolio({ holdings: [] }, 'osrs'), 'osrs');
  assert.equal(c.savedPortfolio('rs3').sales.length, 1);
  assert.equal(c.savedPortfolio('osrs').sales.length, 0);
  c.replacePortfolio(c.validatePortfolio({ holdings: [] }, 'rs3'));
  assert.equal(c.sales.length, 0);
});

const elementText = (element) =>
  descendants(element)
    .map((node) => node.textContent ?? '')
    .join(' ');

function setupSalesView(sales = [], items = []) {
  const view = setup(items),
    { context: c, elements } = view;
  for (const id of ['salesRows', 'salesSummary', 'salesEmpty'])
    elements[id] = new Element('div');
  c.document.createElement = (tag) => new Element(tag);
  c.document.createElementNS = (_, tag) => new Element(tag);
  c.itemLabel = (item) => {
    const el = new Element('span');
    el.textContent = item.name;
    return el;
  };
  Object.assign(c, createItemRows({ ...c, document: c.document }));
  c.queueBackup = () => {};
  c.sales = structuredClone(sales);
  Object.assign(
    c,
    createHistoryView({
      ...c,
      getState: () => c,
      document: c.document,
      confirm: (message) => c.confirm(message),
    }),
  );
  c.renderSales();
  return {
    ...view,
    setRange(from = '', to = '') {
      elements.salesFrom.value = from;
      elements.salesTo.value = to;
      elements.salesFrom.onchange();
    },
    deleteButton: (index = 0) =>
      descendants(elements.salesRows.children[index]).find(
        (el) => el.tag === 'button' && el.textContent === 'Delete sale',
      ),
  };
}

function setupDatedSales() {
  return setupSalesView([
    saleRecord({
      saleId: 'before',
      name: 'Before',
      date: new Date(2026, 11, 4, 23, 59, 59).toISOString(),
    }),
    saleRecord({
      saleId: 'start',
      name: 'Start',
      date: new Date(2026, 11, 5, 0, 0, 0).toISOString(),
      quantity: 1,
    }),
    saleRecord({
      saleId: 'end',
      name: 'End',
      date: new Date(2026, 11, 5, 23, 59, 59, 999).toISOString(),
      quantity: 1,
      price: 150,
      cost: 100,
    }),
    saleRecord({
      saleId: 'after',
      name: 'After',
      date: new Date(2026, 11, 6, 0, 0, 0).toISOString(),
    }),
  ]);
}

test('sales history renders newest first, net proceeds, profit and ROI clearly', () => {
  const { context: c, elements } = setupSalesView([
    saleRecord({ name: 'Old hat' }),
    saleRecord({
      saleId: 'sale-2',
      name: 'New hat',
      date: '2026-12-06T15:00:00.000Z',
      cost: null,
    }),
  ]);
  const newestSale = elementText(elements.salesRows.children[0]);
  assert.equal(elements.salesRows.children.length, 2);
  assert.match(newestSale, /New hat/);
  assert.match(newestSale, /Net proceeds/);
  assert.doesNotMatch(newestSale, /Sale total/);
  assert.ok(newestSale.includes('120 GP/item \u00b7 Invested'));
  assert.ok(!newestSale.includes('2 \u00d7 120 GP/item'));
  assert.match(newestSale, /Unknown/);
  assert.match(elementText(elements.salesRows.children[1]), /50\.0%/);
  assert.match(elementText(elements.salesSummary), /80 GP/);
  c.sales = [];
  c.renderSales();
  assert.equal(elements.salesRows.children.length, 0);
  assert.equal(elements.salesEmpty.hidden, false);
});

test('sales history shows gross proceeds and GE tax details when tax is recorded', () => {
  const { elements } = setupSalesView([saleRecord({ tax: 12 })]);
  const saleDetails = elementText(elements.salesRows.children[0]);
  assert.match(saleDetails, /Gross proceeds 240 GP/);
  assert.match(saleDetails, /GE tax 12 GP/);
  assert.match(saleDetails, /Net proceeds/);
  assert.match(saleDetails, /Total cost/);
  assert.match(saleDetails, /Profit \/ loss/);
  assert.match(saleDetails, /ROI/);
});

test('deleting a sale requires confirmation and persists only the selected history change', () => {
  const first = saleRecord(),
    second = saleRecord({
      saleId: 'sale-2',
      date: '2026-12-06T15:00:00.000Z',
      price: 200,
    });
  const {
    context: c,
    elements,
    storage,
    deleteButton,
  } = setupSalesView([first, second], [hat(), coins(50)]);
  const holdings = JSON.stringify(c.holdings);
  let prompt = '';
  c.confirm = (message) => {
    prompt = message;
    return false;
  };
  deleteButton().onclick();
  assert.match(prompt, /Hat/);
  assert.equal(c.sales.length, 2);
  assert.equal(storage.size, 0);
  c.confirm = () => true;
  deleteButton().onclick();
  assert.equal(c.sales.length, 1);
  assert.equal(c.sales[0].saleId, first.saleId);
  assert.equal(
    JSON.parse(storage.get(PORTFOLIO_KEY)).portfolios.rs3.sales[0].saleId,
    first.saleId,
  );
  assert.equal(JSON.stringify(c.holdings), holdings);
  assert.equal(elements.salesRows.children.length, 1);
  assert.equal(portfolio.salesSummary(c.sales).profit, 80);
  deleteButton().onclick();
  assert.equal(c.sales.length, 0);
  assert.equal(elements.salesEmpty.hidden, false);
  assert.deepEqual(
    JSON.parse(storage.get(PORTFOLIO_KEY)).portfolios.rs3.sales,
    [],
  );
});

test('date filters include both local day boundaries and update only displayed totals', () => {
  const { context: c, elements, storage, setRange } = setupDatedSales();
  setRange('2026-12-05', '2026-12-05');
  assert.equal(elements.salesRows.children.length, 2);
  assert.match(elementText(elements.salesRows.children[0]), /End/);
  assert.match(elementText(elements.salesRows.children[1]), /Start/);
  assert.match(elementText(elements.salesSummary), /\+90 GP/);
  assert.match(elementText(elements.salesSummary), /270 GP/);
  assert.match(elementText(elements.salesSummary), /50\.0%/);
  assert.equal(c.sales.length, 4);
  assert.equal(storage.size, 0);
});

test('From alone includes all sales on and after that local date', () => {
  const { elements, setRange } = setupDatedSales();
  setRange('2026-12-05');
  assert.equal(elements.salesRows.children.length, 3);
  assert.match(elementText(elements.salesRows), /Start/);
  assert.doesNotMatch(elementText(elements.salesRows), /Before/);
});

test('To alone includes all sales through the end of that local date', () => {
  const { elements } = setupDatedSales();
  elements.salesTo.value = '2026-12-05';
  elements.salesTo.onchange();
  assert.equal(elements.salesRows.children.length, 3);
  assert.match(elementText(elements.salesRows), /End/);
  assert.doesNotMatch(elementText(elements.salesRows), /After/);
});

test('Clear dates restores all-time history and the collapsed range label', () => {
  const { elements, setRange } = setupDatedSales();
  setRange('2026-12-05', '2026-12-05');
  elements.clearSalesFilter.onclick();
  assert.equal(elements.salesFrom.value, '');
  assert.equal(elements.salesTo.value, '');
  assert.equal(elements.salesRows.children.length, 4);
  assert.match(elementText(elements.salesSummary), /\+250 GP/);
  assert.equal(elements.salesDateLabel.textContent, 'All time');
  assert.equal(elements.salesFromText.textContent, 'mm/dd/yyyy');
  assert.equal(elements.salesToText.textContent, 'mm/dd/yyyy');
});

test('the date filter label describes selected ranges and prompts for invalid dates', () => {
  const { elements, setRange } = setupDatedSales();
  assert.equal(elements.salesDateLabel.textContent, 'All time');
  setRange('2026-12-05');
  assert.match(elements.salesDateLabel.textContent, /^From .*2026/);
  assert.equal(elements.salesFromText.textContent, '12/05/2026');
  assert.equal(elements.salesToText.textContent, 'mm/dd/yyyy');
  setRange('', '2026-12-06');
  assert.match(elements.salesDateLabel.textContent, /^Through .*2026/);
  setRange('2026-12-05', '2026-12-06');
  assert.match(elements.salesDateLabel.textContent, /2026.*2026/);
  setRange('2026-12-05', '2026-12-05');
  assert.equal(elements.salesDateLabel.textContent.match(/2026/g).length, 1);
  setRange('2026-12-06', '2026-12-05');
  assert.equal(elements.salesDateLabel.textContent, 'Check dates');
  assert.equal(elements.salesDateFilter.hidden, false);
});

test('a date range with no matching sales shows the empty state and hides totals', () => {
  const { elements, setRange } = setupDatedSales();
  setRange('2027-01-01');
  assert.equal(elements.salesRows.children.length, 0);
  assert.equal(elements.salesSummary.hidden, true);
  assert.equal(elements.salesEmpty.hidden, false);
  assert.match(elements.salesEmpty.textContent, /date range/);
});

test('a reversed date range shows validation and recovers when corrected', () => {
  const { elements, setRange } = setupDatedSales();
  setRange('2026-12-06', '2026-12-05');
  assert.equal(elements.salesRangeStatus.hidden, false);
  assert.match(elements.salesRangeStatus.textContent, /end date/i);
  assert.equal(elements.salesEmpty.hidden, true);
  assert.equal(elements.salesSummary.hidden, true);
  assert.equal(elements.salesRows.children.length, 0);
  setRange('2026-12-05', '2026-12-05');
  assert.equal(elements.salesRangeStatus.hidden, true);
  assert.equal(elements.salesSummary.hidden, false);
  assert.equal(elements.salesRows.children.length, 2);
});

test('deleting a filtered sale preserves hidden sales and updates filtered totals', () => {
  const {
    context: c,
    elements,
    storage,
    setRange,
    deleteButton,
  } = setupDatedSales();
  setRange('2026-12-05', '2026-12-05');
  c.confirm = () => true;
  deleteButton().onclick();
  assert.deepEqual(
    Array.from(c.sales, (sale) => sale.saleId),
    ['before', 'start', 'after'],
  );
  assert.deepEqual(
    JSON.parse(storage.get(PORTFOLIO_KEY)).portfolios.rs3.sales.map(
      (sale) => sale.saleId,
    ),
    ['before', 'start', 'after'],
  );
  assert.equal(elements.salesRows.children.length, 1);
  assert.match(elementText(elements.salesRows), /Start/);
  assert.match(elementText(elements.salesSummary), /\+40 GP/);
  assert.match(elementText(elements.salesSummary), /120 GP/);
  assert.match(elementText(elements.salesSummary), /50\.0%/);
  assert.equal(elements.salesFrom.value, '2026-12-05');
  assert.equal(elements.salesTo.value, '2026-12-05');
});
