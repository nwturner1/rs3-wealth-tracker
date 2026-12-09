import { createItemImagePreloader } from './ui/components/item-images.js';
import { createMarketData } from './application/market-data.js';
import { createItemSearch } from './ui/components/item-search.js';
import { createPortfolioPersistence } from './application/portfolio-persistence.js';
import { createSettingsView } from './ui/views/settings.js';
import { createPositionDialogs } from './ui/components/position-dialogs.js';
import { createItemLabel } from './ui/components/item-label.js';
import { installPullRefresh } from './ui/components/pull-refresh.js';
import { createItemReorder } from './ui/components/item-reorder.js';
import { createItemRows } from './ui/components/item-rows.js';
import { createHoldingsView } from './ui/views/holdings.js';
import { createHistoryView } from './ui/views/history.js';
import { createTradingView } from './ui/views/trading.js';
import { createDashboardView } from './ui/views/dashboard.js';
import { backupPortfolios } from './backup/format.js';
import { createPortfolioActions } from './application/portfolio-actions.js';
import { createPortfolioHandlers } from './ui/portfolio-handlers.js';
import { createAppUpdatePreparer } from './application/app-updates.js';
import {
  acquirePortfolioWriter,
  createPortfolioStore,
  portfolioDefaults,
  validatePortfolioData,
} from './storage/portfolio-store.js';
import {
  cachedTrades,
  holdingPriceUpdates,
  holdingsValue,
  isLivePricedItem,
  itemValuation,
  marketWithFallbacks,
  reportedTrades,
  trackerGame,
  tradingCapital,
} from './domain/portfolio.js';

const $ = (id) => document.getElementById(id);
const addToInvestments = () =>
  ($('holdingDestination')?.value ??
    (['owned', 'invested'].includes($('holdingFilter')?.value)
      ? $('holdingFilter').value
      : (sessionStorage.getItem('rs3-holdings-group') ?? 'invested'))) ===
  'invested';
const load = (k, d) => {
    try {
      return JSON.parse(localStorage.getItem(k)) ?? d;
    } catch {
      return d;
    }
  },
  save = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const game = trackerGame(
  new URLSearchParams(location.search).get('game') ?? load('rs3-game', 'rs3'),
);
const gameKey = (key, id = game.id) => id + '-' + key;
const marketData = createMarketData({ game, load, save, gameKey });
const portfolioWriter = await acquirePortfolioWriter();
window.addEventListener('pagehide', () => {
  portfolioWriter.release();
});
window.addEventListener('pageshow', (event) => {
  if (event.persisted) location.reload();
});
let portfolioStore;
try {
  portfolioStore = createPortfolioStore({
    canWrite: () => portfolioWriter.writable,
  });
} catch (error) {
  status('Saved portfolio could not be loaded: ' + error.message);
  throw error;
}
let persistenceError = '';
if (portfolioWriter.writable) {
  try {
    portfolioStore.migrate();
  } catch (error) {
    persistenceError = error.message;
  }
}
const accessNotice = $('portfolioAccessNotice');
accessNotice.hidden = portfolioWriter.writable;
if (!navigator.locks)
  accessNotice.textContent =
    'This browser cannot safely coordinate portfolio writes. Use a supported browser over HTTPS.';
function savedPortfolio(id) {
  return portfolioStore.read().portfolios[id];
}
const initialPortfolio = savedPortfolio(game.id);
let { holdings, flips, balances, legacyInvestmentGP, history, sales, prefs } =
  initialPortfolio ?? portfolioDefaults;
let busy = false,
  market = load(gameKey('market'), null);
let failedRefreshAt = null;
let appUpdateCheck = null;
const prepareAppUpdate = createAppUpdatePreparer();
const savedChartHoldingLimit = load('rs3-chart-holding-limit', null);
let chartHoldingLimit =
  Number.isSafeInteger(savedChartHoldingLimit) && savedChartHoldingLimit >= 0
    ? savedChartHoldingLimit
    : 5;
let usingExample = !initialPortfolio;
const gp = (v) =>
  Math.abs(v) >= 1e9
    ? (v / 1e9).toFixed(2) + 'B'
    : Math.abs(v) >= 1e6
      ? (v / 1e6).toFixed(2) + 'M'
      : Math.round(v).toLocaleString('en-US');
const total = (items = holdings, positions = flips) =>
  holdingsValue(items) + tradingCapital(positions, market, undefined, game.id);
const flipValuation = (item) =>
  itemValuation(
    item.id,
    cachedTrades(item.id, market, game.id),
    Date.now() / 1000,
    market?.valuations?.[item.id],
    game.id,
  );
const unpricedPositions = () =>
  holdings.filter((item) => item.quantity > 0 && item.unit === null).length +
  flips.filter((item) => item.quantity > 0 && flipValuation(item).unit === null)
    .length;
function viewState() {
  return {
    ...currentPortfolio(),
    market,
    failedRefreshAt,
    chartHoldingLimit,
    usingExample,
    game,
  };
}
function status(message) {
  const line = $('status');
  line.textContent = message;
  line.hidden = !message;
}
function snapshot() {
  if (usingExample || !portfolioWriter.writable) return;
  try {
    persistPortfolio();
    queueBackup();
  } catch (error) {
    status(error.message);
  }
}
function syncHoldingPrices(updates) {
  return holdings.map((holding, index) => {
    const quote = updates[index];
    return holding.automatic && quote
      ? {
          ...holding,
          unit: quote.unit,
          tradeTime: quote.time,
          method: quote.method,
        }
      : { ...holding };
  });
}
function applyMarket(m, updates) {
  const next = syncHoldingPrices(updates);
  if (usingExample) holdings = next;
  else persistPortfolio({ holdings: next }, m);
  market = m;
  try {
    save(gameKey('market'), m);
  } catch {
    /* The quote cache is optional. Portfolio persistence already succeeded. */
  }
  holdings.forEach((holding, index) => updateEditorPrice(index, null, holding));
  if (!usingExample) queueBackup();
  render();
}
async function refresh({ automatic = false } = {}) {
  checkForAppUpdate();
  if (busy) return;
  const age = Date.now() - market?.at;
  if (automatic && Number.isFinite(market?.at) && age >= 0 && age < 300000)
    return;
  if (!holdings.length && !flips.length) {
    renderTrades();
    status(
      'Add an item under Long-term Holdings or Active Flips to check prices',
    );
    return;
  }
  busy = true;
  document.documentElement.dataset.refreshing = 'true';
  try {
    const latest = (await marketData.latest()).data;
    if (!latest || typeof latest !== 'object' || Array.isArray(latest))
      throw Error('Unexpected price response');
    const itemTrades = {},
      now = Date.now() / 1000;
    for (const [id, raw] of Object.entries(latest)) {
      if (!isLivePricedItem(Number(id), game.id)) continue;
      const trades = reportedTrades(raw, now);
      if (trades.length) itemTrades[id] = trades;
    }
    const updates = holdingPriceUpdates(holdings, itemTrades, now, game.id);
    const nextMarket = marketWithFallbacks(
      itemTrades,
      market,
      new Set([...holdings, ...flips].map((item) => item.id)),
      now,
      game.id,
    );
    const projected =
      holdingsValue(
        holdings.map((holding, index) => ({ ...holding, ...updates[index] })),
      ) + tradingCapital(flips, nextMarket, undefined, game.id);
    if (!Number.isSafeInteger(projected))
      throw Error('Updated total too large');
    applyMarket(nextMarket, updates);
    updateFlipPrices();
    renderTrades();
    failedRefreshAt = null;
    status('');
  } catch (e) {
    failedRefreshAt = Date.now();
    status('Live prices unavailable · try refreshing again');
  } finally {
    renderMarketSummary();
    renderHoldingQuoteStatus();
    busy = false;
    document.documentElement.dataset.refreshing = 'false';
  }
}
function openPortfolio({ persist = true } = {}) {
  const firstOpen = $('app').hidden;
  $('app').hidden = false;
  if (persist && market && portfolioWriter.writable) {
    const quotes = Object.fromEntries(
      holdings.map((item) => [item.id, cachedTrades(item.id, market, game.id)]),
    );
    const updates = holdingPriceUpdates(
      holdings,
      quotes,
      Date.now() / 1000,
      game.id,
    );
    if (
      Number.isSafeInteger(
        total(
          holdings.map((holding, index) => ({ ...holding, ...updates[index] })),
        ),
      )
    ) {
      if (usingExample) holdings = syncHoldingPrices(updates);
      else {
        try {
          persistPortfolio({ holdings: syncHoldingPrices(updates) });
        } catch (error) {
          persistenceError = error.message;
        }
      }
    }
  }
  render();
  renderEditor();
  renderFlips();
  renderTrades();
  renderMarketSummary();
  if (persist) snapshot();
  renderHistory();
  status(persistenceError);
  persistenceError = '';
  if (firstOpen) queueMicrotask(() => refresh({ automatic: true }));
}
const { searchItems } = createItemSearch({
  $,
  getState: viewState,
  itemCatalog: marketData.itemCatalog,
  addToInvestments,
  editPosition: (...args) => editPosition(...args),
  createHolding: (...args) => createHolding(...args),
  itemLabel: (item) => itemLabel(item),
});
const { itemLabel } = createItemLabel({ game });
const persistPortfolio = createPortfolioPersistence({
  store: portfolioStore,
  game,
  getPortfolio: () => currentPortfolio(),
  getMarket: () => market,
  publish(next) {
    ({ holdings, flips, balances, legacyInvestmentGP, history, sales, prefs } =
      next);
    usingExample = false;
    $('exampleNotice').hidden = true;
  },
});
function savePortfolioData() {
  persistPortfolio({}, market, false);
}
function portfolioChanged() {
  queueBackup();
  render();
  renderTrades();
  renderMarketSummary();
}
function savePortfolio(changes = {}) {
  persistPortfolio(changes);
  portfolioChanged();
}
const actions = createPortfolioActions({
  game,
  getPortfolio: () => currentPortfolio(),
  getMarket: () => market,
  commit: (changes) => persistPortfolio(changes),
});
const { createHolding, editedHoldings, editedFlips } = actions;
const {
  addItem,
  moveHolding,
  removeItem,
  sellHolding,
  saveFlips,
  addFlip,
  removeFlip,
  reorderItems,
  undoRemove,
  undoFlipRemove,
} = createPortfolioHandlers({
  actions,
  $,
  gp,
  status,
  changed: portfolioChanged,
  renderEditor: () => renderEditor(),
  renderFlips: () => renderFlips(),
  searchItems,
  showHoldingGroup,
});
const { setupItemReorder } = createItemReorder({ reorderItems });
const {
  renderMarketSummary,
  quoteDetails,
  updateQuoteDetails,
  renderFlips,
  updateFlipPrices,
  renderTrades,
} = createTradingView({
  $,
  gp,
  getState: viewState,
  unpricedPositions,
  actions,
  positionRow: (...args) => positionRow(...args),
  appendItemActivity: (...args) => appendItemActivity(...args),
  setupItemReorder,
  emptyMessage: (text) => emptyMessage(text),
  flipValuation,
  valuationIssue: (value) => valuationIssue(value),
  itemRow: (...args) => itemRow(...args),
});
const { render } = createDashboardView({
  $,
  game,
  gp,
  total,
  unpricedPositions,
  getState: viewState,
  renderHoldingQuoteStatus: () => renderHoldingQuoteStatus(),
  renderHistory: () => renderHistory(),
});
const {
  valuationIssue,
  holdingQuoteIssue,
  editorPriceDetail,
  renderHoldingQuoteStatus,
  updateEditorPrice,
  renderEditor,
} = createHoldingsView({
  $,
  gp,
  getState: viewState,
  quoteDetails,
  updateQuoteDetails,
  updatePositionSummary: (...args) => updatePositionSummary(...args),
  positionRow: (...args) => positionRow(...args),
  appendItemActivity: (...args) => appendItemActivity(...args),
  setupItemReorder,
  emptyMessage: (text) => emptyMessage(text),
});
const {
  holdingBadge,
  holdingQuantity,
  emptyMessage,
  updatePositionSummary,
  itemRow,
  overflowMenu,
  positionRow,
  appendItemActivity,
} = createItemRows({
  game,
  gp,
  itemLabel,
  editPosition: (...args) => editPosition(...args),
  saleDialog: (...args) => saleDialog(...args),
  moveHolding,
  removeFlip,
  removeItem,
  positionFocus: (...args) => positionFocus(...args),
  flipValuation,
  getMarket: () => market,
});
const { editPosition, saleDialog, searchDialog, positionFocus } =
  createPositionDialogs({
    $,
    game,
    gp,
    getState: viewState,
    createHolding,
    editedHoldings,
    editedFlips,
    savePortfolio,
    saveFlips,
    addItem,
    addFlip,
    sellHolding,
    status,
    searchItems,
    addToInvestments,
    total,
    itemLabel,
    renderEditor,
    renderFlips,
    emptyMessage,
    editorPriceDetail,
  });
const { renderSales, renderHistory } = createHistoryView({
  $,
  gp,
  getState: viewState,
  persistPortfolio,
  queueBackup: () => queueBackup(),
  status,
  itemLabel,
  itemRow,
  overflowMenu,
  total,
  unpricedPositions,
});
const currentPortfolio = () => ({
  holdings,
  flips,
  balances,
  legacyInvestmentGP,
  history,
  sales,
  prefs,
});
function replacePortfolio(portfolio) {
  ({
    holdings,
    flips,
    balances,
    legacyInvestmentGP,
    history,
    sales = [],
    prefs,
  } = portfolio);
  actions.resetUndo();
  $('undoRemove').hidden = true;
}
const {
  queueBackup,
  restoreBackup,
  start: startBackups,
} = createSettingsView({
  $,
  game,
  portfolioWriter,
  portfolioStore,
  savedPortfolio,
  currentPortfolio,
  getState: viewState,
  setExample: (value) => {
    usingExample = value;
  },
  savePortfolioData,
  replacePortfolio,
  openPortfolio,
  searchItems,
  status,
  load,
  gameKey,
});
const preloadItemImages = createItemImagePreloader();
let examplePortfoliosRequest;
function examplePortfolios() {
  return (examplePortfoliosRequest ??= (async () => {
    const response = await fetch('./example-portfolio.json');
    if (!response.ok) throw Error('Example portfolio unavailable');
    return backupPortfolios(await response.json());
  })());
}
function preloadPortfolioImages() {
  const portfolios = portfolioStore.read().portfolios;
  preloadItemImages(portfolios);
  if (portfolios.rs3 && portfolios.osrs) return;
  void examplePortfolios()
    .then((examples) => {
      preloadItemImages(
        Object.fromEntries(
          ['rs3', 'osrs'].map((id) => [id, portfolios[id] ?? examples[id]]),
        ),
      );
    })
    .catch(() => {});
}
async function loadExample() {
  try {
    const example = (await examplePortfolios())[game.id];
    if (!usingExample) return;
    replacePortfolio(validatePortfolioData(example, game.id, market));
  } catch {
    if (!usingExample) return;
    $('exampleNotice').hidden = false;
    openPortfolio();
    status(
      'Example portfolio unavailable · you can restore a backup under Settings',
    );
    return;
  }
  $('exampleNotice').hidden = false;
  openPortfolio();
}
$('undoFlipRemove').onclick = undoFlipRemove;
$('undoRemove').onclick = undoRemove;
const tabs = document.querySelectorAll('#app button[data-page]');
let dismissingMenuRow = null;

function closeOutsideItemMenus(target) {
  let closed = false;

  document.querySelectorAll('.item-actions[open]').forEach((menu) => {
    if (!menu.contains(target)) {
      menu.open = false;
      closed = true;
    }
  });

  return closed;
}

document.addEventListener(
  'pointerdown',
  (event) => {
    dismissingMenuRow = null;

    if (!event.isPrimary || event.button !== 0) return;
    if (!(event.target instanceof Element)) return;

    if (closeOutsideItemMenus(event.target)) {
      dismissingMenuRow = event.target.closest('.position-row');
    }
  },
  true,
);

document.addEventListener(
  'touchstart',
  (event) => {
    if (!(event.target instanceof Element)) return;

    if (closeOutsideItemMenus(event.target)) {
      dismissingMenuRow = event.target.closest('.position-row');
    }
  },
  true,
);

document.addEventListener(
  'click',
  (event) => {
    if (!(event.target instanceof Element)) return;

    const closed = closeOutsideItemMenus(event.target);
    const row = event.target.closest('.position-row');
    const interactive = event.target.closest(
      'a, button, summary, input, select, textarea, .item-actions',
    );

    const dismissing = closed || (row && row === dismissingMenuRow);

    dismissingMenuRow = null;

    if (dismissing && row && !interactive) {
      event.preventDefault();
      event.stopPropagation();
    }
  },
  true,
);
document.addEventListener('change', (event) => {
  if (event.target.matches('select')) event.target.blur();
});
const pages = [...document.querySelectorAll('#app .page')];
function showHoldingGroup(group) {
  const value = ['owned', 'invested'].includes(group) ? group : 'all';
  $('holdingFilter').value = value;
  sessionStorage.setItem('rs3-holdings-filter', value);
  if (value !== 'all') sessionStorage.setItem('rs3-holdings-group', value);
  if (!$('app').hidden) renderEditor();
}
showHoldingGroup(sessionStorage.getItem('rs3-holdings-filter') ?? 'all');
$('holdingFilter').onchange = () => showHoldingGroup($('holdingFilter').value);
const isTradingPage = (page) =>
  ['flipping', 'longterm', 'trades'].includes(page);
const pageScrollKey = (page) => (isTradingPage(page) ? 'trading' : page);
const pageScrollPositions = new Map();
let currentPage = 'dashboard';
function showPage(page) {
  const trading = isTradingPage(page);
  if (trading) sessionStorage.setItem('rs3-trading-page', page);
  $('trading').hidden = !trading;
  document.querySelectorAll('.item-actions[open]').forEach((menu) => {
    menu.open = false;
  });
  for (const button of tabs) {
    const active =
      button.dataset.page === page ||
      (trading && button.dataset.page === 'trading');
    button.classList.toggle('selected', active);
    if (button.hasAttribute('aria-pressed'))
      button.setAttribute('aria-pressed', String(active));
    else if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  pages.forEach((section) => (section.hidden = section.id !== page));
}
function navigateToPage(page) {
  pageScrollPositions.set(pageScrollKey(currentPage), window.scrollY);
  showPage(page);
  currentPage = page;
  sessionStorage.setItem('rs3-current-page', page);
  window.scrollTo(0, pageScrollPositions.get(pageScrollKey(page)) ?? 0);
}
$('restoreExample').onclick = () => {
  navigateToPage('settings');
  $('backupHeading').focus({ preventScroll: true });
  $('backupHeading').scrollIntoView({ block: 'start' });
};
const previousPage = sessionStorage.getItem('rs3-current-page');
const savedPage =
  previousPage === 'alerts'
    ? 'settings'
    : previousPage === 'holdings'
      ? 'longterm'
      : previousPage === 'trades' &&
          sessionStorage.getItem('rs3-trade-group') === 'holding'
        ? 'longterm'
        : previousPage;
sessionStorage.removeItem('rs3-trade-group');
const initialPage = pages.some((section) => section.id === savedPage)
  ? savedPage
  : 'dashboard';
currentPage = initialPage;
showPage(initialPage);
sessionStorage.setItem('rs3-current-page', initialPage);
tabs.forEach(
  (tab) =>
    (tab.onclick = () => {
      const savedTradingPage = sessionStorage.getItem('rs3-trading-page');
      const page =
        tab.dataset.page === 'trading'
          ? isTradingPage(savedTradingPage)
            ? savedTradingPage
            : 'trades'
          : tab.dataset.page;
      navigateToPage(page);
    }),
);
installPullRefresh({
  indicator: $('pullRefresh'),
  refresh,
  isBusy: () => busy,
});
function checkForAppUpdate() {
  if (!navigator.onLine || document.hidden) return;
  if (appUpdateCheck) return appUpdateCheck;
  appUpdateCheck = (async () => {
    try {
      const response = await fetch('./', { cache: 'no-cache' });
      if (!response.ok) return;
      const page = new DOMParser().parseFromString(
        await response.text(),
        'text/html',
      );
      const script = page
        .querySelector('script[type="module"][src]')
        ?.getAttribute('src');
      if (script) {
        const latest = new URL(script, response.url || location.href),
          current = new URL(import.meta.url);
        if (
          latest.pathname === current.pathname &&
          latest.searchParams.get('v') !== current.searchParams.get('v')
        ) {
          $('appUpdateNotice').hidden = false;
          const registration =
            await navigator.serviceWorker?.getRegistration?.();
          if (registration)
            prepareAppUpdate(registration).catch(() =>
              status(
                'Could not prepare the app update · tap Update app to retry',
              ),
            );
        }
      }
    } catch {
    } finally {
      appUpdateCheck = null;
    }
  })();
  return appUpdateCheck;
}
$('updateApp').onclick = async () => {
  $('updateApp').disabled = true;
  try {
    const registration = await navigator.serviceWorker?.getRegistration?.();
    await prepareAppUpdate(registration);
    location.reload();
  } catch {
    $('updateApp').disabled = false;
    status('Could not update the app · try Update app again');
  }
};
window.addEventListener('pageshow', checkForAppUpdate);
window.addEventListener('focus', checkForAppUpdate);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) checkForAppUpdate();
});
const gameMode = $('gameMode');
gameMode.value = game.id;
const nextGame = trackerGame(game.id === 'rs3' ? 'osrs' : 'rs3');
$('gameModeLabel').textContent = game.id === 'rs3' ? 'RS3' : 'Old School';
gameMode.setAttribute(
  'aria-label',
  game.name + ' portfolio. Switch to ' + nextGame.name,
);
gameMode.title = 'Switch to ' + nextGame.name;
// Focus restored by browser chrome does not imply keyboard navigation intent.
let gameSwitchKeyboardIntent = false;
let gameSwitchFocusRestored = false;
window.addEventListener('blur', () => {
  gameSwitchKeyboardIntent = false;
  gameSwitchFocusRestored = true;
});
document.addEventListener(
  'keydown',
  (event) => {
    if (event.key === 'Tab') gameSwitchKeyboardIntent = true;
  },
  true,
);
gameMode.addEventListener('pointerdown', () => {
  gameSwitchKeyboardIntent = true;
});
gameMode.addEventListener('focus', () => {
  if (gameSwitchFocusRestored && !gameSwitchKeyboardIntent) gameMode.blur();
});
gameMode.addEventListener('keydown', (event) => {
  if (
    (event.key === 'Enter' || event.key === ' ') &&
    !gameSwitchKeyboardIntent
  ) {
    event.preventDefault();
    gameMode.blur();
  }
});
document.title = game.tag + ' Wealth Tracker';
$('wikiSource').href = 'https://' + game.wiki + '/w/RuneScape:Real-time_Prices';
$('highAlchLink').href =
  'https://prices.runescape.wiki/' + game.market + '/alchemy';
gameMode.onclick = () => {
  gameMode.disabled = true;
  save('rs3-game', nextGame.id);
  const url = new URL(location.href);
  url.searchParams.set('game', nextGame.id);
  location.assign(url);
};
window.addEventListener('focus', () => {
  if (
    document.documentElement.dataset.inputMethod === 'pointer' &&
    document.activeElement === gameMode
  )
    gameMode.blur();
});
const chartLimitInput = $('chartHoldingLimit');
chartLimitInput.value = chartHoldingLimit;
chartLimitInput.onchange = () => {
  const limit = chartLimitInput.valueAsNumber;
  if (!Number.isSafeInteger(limit) || limit < 0) {
    chartLimitInput.value = chartHoldingLimit;
    return;
  }
  chartHoldingLimit = limit;
  save('rs3-chart-holding-limit', limit);
  render();
};
if ('serviceWorker' in navigator)
  navigator.serviceWorker
    .register('./sw.js', { updateViaCache: 'none' })
    .catch((e) => status('Offline setup failed: ' + e.message));
preloadPortfolioImages();
if (usingExample) loadExample();
else {
  if (!Number.isSafeInteger(total())) market = null;
  openPortfolio();
}
setInterval(() => {
  if (!$('app').hidden) refresh({ automatic: true });
}, 300000);
startBackups();
