import { backupPickerOptions, backupPortfolios, pickBackupFile, setupBackupAutosave, usesSharedBackup } from './backup-autosave.js?v=103';
import { prepareAppUpdate } from './app-updates.js?v=55';
import { openDialog, closeDialog } from './shared-dialog.js?v=96';
import { setupOneDriveBackup } from './onedrive-backup.js?v=104';
import { acquirePortfolioWriter, createPortfolioStore, portfolioDefaults, validatePortfolioData, withPortfolioSnapshot } from './portfolio-storage.js?v=105';
import {
  INVESTMENTS, MAX_QUOTE_AGE, buildChartEntries, cachedTrades, hasHolding, holdingPriceUpdates, holdingsValue, isInvested, marketQuoteCounts, marketValuation, marketWithFallbacks,
  ownedCategory, portfolioValues, readFlips, readPortfolio, readSales, recentTrades, reportedTrades, saleAmounts, saleValues, salesSummary, trackerGame, tradingCapital
} from './portfolio.js?v=105';

const $ = id => document.getElementById(id);
const addToInvestments = () => ($('holdingDestination')?.value ?? (['owned', 'invested'].includes($('holdingFilter')?.value) ? $('holdingFilter').value : sessionStorage.getItem('rs3-holdings-group') ?? 'invested')) === 'invested';
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d } catch { return d } }, save = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const game = trackerGame(new URLSearchParams(location.search).get('game') ?? load('rs3-game', 'rs3'));
const gameKey = (key, id = game.id) => id + '-' + key;
const portfolioWriter = await acquirePortfolioWriter();
window.addEventListener('pagehide', () => { portfolioWriter.release(); });
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
let portfolioStore;
try { portfolioStore = createPortfolioStore({ canWrite: () => portfolioWriter.writable }); }
catch (error) { $('status').textContent = 'Saved portfolio could not be loaded: ' + error.message; throw error; }
let persistenceError = '';
if (portfolioWriter.writable) { try { portfolioStore.migrate(); } catch (error) { persistenceError = error.message; } }
const accessNotice = $('portfolioAccessNotice');
accessNotice.hidden = portfolioWriter.writable;
if (!navigator.locks) accessNotice.textContent = 'This browser cannot safely coordinate portfolio writes. Use a supported browser over HTTPS.';
function savedPortfolio(id) { return portfolioStore.read().portfolios[id]; }
const initialPortfolio = savedPortfolio(game.id);
let { holdings, flips, balances, legacyInvestmentGP, history, sales, prefs } = initialPortfolio ?? portfolioDefaults;
let selected = -1, busy = false, market = load(gameKey('market'), null), lastX = null, lastY = null;
let chartEntries = [];
let failedRefreshAt = null;
let appUpdateCheck = null;
const savedChartHoldingLimit = load('rs3-chart-holding-limit', null);
let chartHoldingLimit = Number.isSafeInteger(savedChartHoldingLimit) && savedChartHoldingLimit >= 0 ? savedChartHoldingLimit : 5;
let catalog = load(gameKey('item-catalog'), null), catalogRequest = null;
let removedHistory = [], removedFlip = null, usingExample = !initialPortfolio;
const gp = v => Math.abs(v) >= 1e9 ? (v / 1e9).toFixed(2) + 'B' : Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : Math.round(v).toLocaleString('en-US');
const total = (items = holdings, positions = flips) => holdingsValue(items) + tradingCapital(positions, market);
const flipValuation = item => marketValuation(cachedTrades(item.id, market), Date.now()/1000, market?.valuations?.[item.id]);
const unpricedPositions = () => holdings.filter(item => item.quantity > 0 && item.unit === null).length + flips.filter(item => item.quantity > 0 && flipValuation(item).unit === null).length;
const pct = (v, t) => t ? 100 * v / t : 0;
function status(message) {
  const line = $('status');
  line.textContent = message; line.hidden = !message;
}
function snapshot() {
  if (usingExample || !portfolioWriter.writable) return;
  try { persistPortfolio(); queueBackup(); } catch (error) { status(error.message); }
}
function renderMarketSummary() {
  const { quoted, tracked } = marketQuoteCounts(holdings, flips, market);
  const failed = failedRefreshAt !== null, checked = new Date(market?.at);
  const missing = unpricedPositions();
  const summary = `${quoted} of ${tracked} quotes ${failed ? 'saved' : 'fresh'}${missing ? ` · ${missing} unpriced position${missing === 1 ? '' : 's'} excluded from total` : ''}`;
  const line = $('lastMarketCheck');
  if (Number.isFinite(checked.getTime())) {
    const time = document.createElement('time');
    time.dateTime = checked.toISOString(); time.textContent = checked.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    time.title = checked.toLocaleString();
    line.replaceChildren(summary + ' · Updated ', time);
  } else line.textContent = summary + ' · Not updated yet';
  line.hidden = false;
}
function syncHoldingPrices(updates) {
  return holdings.map((holding, index) => {
    const quote = updates[index];
    return holding.automatic && quote ? { ...holding, unit: quote.unit, tradeTime: quote.time, method: quote.method } : { ...holding };
  });
}
function applyMarket(m, updates) {
  const next = syncHoldingPrices(updates);
  if (usingExample) holdings = next;
  else persistPortfolio({ holdings: next }, m);
  market = m;
  try { save(gameKey('market'), m); } catch { /* The quote cache is optional. Portfolio persistence already succeeded. */ }
  holdings.forEach((holding, index) => updateEditorPrice(index, null, holding));
  if (!usingExample) queueBackup();
  render();
}
const normalize = s => String(s).toLowerCase().replace(/3rd/g, 'third').replace(/[^a-z0-9]/g, '');
const tradeTimeFormat = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });
async function wiki(path) { const r = await fetch('https://prices.runescape.wiki/api/v2/' + game.market + path, { headers: { Accept: 'application/json', 'Api-User-Agent': 'rs3-wealth-tracker - RS3/OSRS portfolio valuation (+https://github.com/nwturner1/rs3-wealth-tracker)' }, cache: 'no-store', signal: AbortSignal.timeout(15000) }); if (!r.ok) throw Error('Wiki HTTP ' + r.status); return r.json(); }
async function refresh() {
  checkForAppUpdate();
  if (busy) return;
  if (!holdings.length && !flips.length) { renderTrades(); status('Add an item under Long-term Holdings or Active Flips to check prices'); return; }
  busy = true; document.documentElement.dataset.refreshing = 'true'; status('Checking Wiki prices…');
  try {
    const latest = (await wiki('/latest')).data;
    if (!latest || typeof latest !== 'object' || Array.isArray(latest)) throw Error('Unexpected price response');
    const itemTrades = {}, now = Date.now() / 1000;
    for (const [id, raw] of Object.entries(latest)) {
      const trades = reportedTrades(raw, now);
      if (trades.length) itemTrades[id] = trades;
    }
    const updates = holdingPriceUpdates(holdings, itemTrades, now);
    const nextMarket = marketWithFallbacks(itemTrades, market, new Set([...holdings, ...flips].map(item => item.id)), now);
    const projected = holdingsValue(holdings.map((holding, index) => ({ ...holding, ...updates[index] }))) + tradingCapital(flips, nextMarket);
    if (!Number.isSafeInteger(projected)) throw Error('Updated total too large');
    applyMarket(nextMarket, updates); updateFlipPrices(); renderTrades();
    failedRefreshAt = null; status('');
  } catch (e) {
    failedRefreshAt = Date.now();
    status('Live prices unavailable · try refreshing again');

  } finally {
    renderMarketSummary(); renderHoldingQuoteStatus(); busy = false; document.documentElement.dataset.refreshing = 'false';
  }
}
function openPortfolio({ persist = true } = {}) {
  const firstOpen = $('app').hidden;
  $('app').hidden = false;
  if (persist && market && portfolioWriter.writable) {
    const quotes = Object.fromEntries(holdings.map(item => [item.id, cachedTrades(item.id, market)]));
    const updates = holdingPriceUpdates(holdings, quotes, Date.now()/1000);
    if (Number.isSafeInteger(total(holdings.map((holding, index) => ({ ...holding, ...updates[index] }))))) {
      if (usingExample) holdings = syncHoldingPrices(updates);
      else { try { persistPortfolio({ holdings: syncHoldingPrices(updates) }); } catch (error) { persistenceError = error.message; } }
    }
  }
  render(); renderEditor(); renderFlips(); renderTrades(); renderMarketSummary(); if (persist) snapshot(); renderHistory();
  status(persistenceError); persistenceError = '';
  if (firstOpen) queueMicrotask(refresh);
}
async function itemCatalog() {
  if (catalog?.items?.length && Date.now() - catalog.at < 86400000) return catalog.items;
  if (!catalogRequest) catalogRequest = (async () => {
    try {
      const items = await wiki('/mapping');
      if (!Array.isArray(items)) throw Error('Unexpected item catalog');
      catalog = { at: Date.now(), items: [{ id: 995, name: 'Coins' }, ...items.filter(x => Number.isSafeInteger(x.id) && x.id > 0 && x.id !== 995 && typeof x.name === 'string').map(({ id, name }) => ({ id, name }))] };
      save(gameKey('item-catalog'), catalog); return catalog.items;
    } catch (e) { if (catalog?.items?.length) return catalog.items; throw e; }
    finally { catalogRequest = null; }
  })();
  return catalogRequest;
}
async function searchItems(view) {
  const isFlip = view === 'flipping';
  const input = $('itemSearch'), box = $('searchResults'), message = $('searchStatus');
  if (!input || input.dataset.view !== view) return;
  const query = input.value.trim(); box.replaceChildren();
  const term = normalize(query), isId = /^\d+$/.test(query);
  if (!isId && term.length < 2) { message.textContent = 'Enter at least two characters, or an item ID.'; return; }
  message.textContent = 'Searching item catalog…';
  try {
    const items = await itemCatalog();
    if (!input.isConnected || input.value.trim() !== query) return;
    const matches = items.filter(x => (!isFlip || x.id !== 995) && (isId ? x.id === Number(query) : normalize(x.name).includes(term))).sort((a, b) => Number(normalize(b.name) === term) - Number(normalize(a.name) === term) || a.name.localeCompare(b.name));
    const tracked = isFlip ? flips : holdings;
    const invested = addToInvestments();
    const destination = invested ? 'Invested' : 'Owned';
    box.replaceChildren();
    message.textContent = matches.length ? `${Math.min(matches.length, 20)} of ${matches.length} matches` : 'No matching items.';
    for (const item of matches.slice(0, 20)) {
      const row = document.createElement('div'), button = document.createElement('button'); row.className = 'search-result';
      button.type = 'button'; button.disabled = isFlip ? tracked.some(h => h.id === item.id) : hasHolding(tracked, item.id, invested);
      button.textContent = button.disabled ? 'Tracked' : isFlip ? 'Add' : 'Add to ' + destination;
      button.setAttribute('aria-label', (button.disabled ? 'Tracked ' : 'Add ') + item.name + (isFlip ? '' : ' to ' + destination));
      button.onclick = () => {
        if (!button.isConnected) return;
        editPosition(isFlip ? 'flip' : 'holding', -1, isFlip
          ? { id: item.id, name: item.name, quantity: 1, buy: null, target: null }
          : createHolding(item, invested));
      };
      row.append(itemLabel(item), button); box.append(row);
    }
  } catch (e) { if (input.value.trim() === query) message.textContent = 'Item search unavailable. Try Search again when online. (' + e.message + ')'; }
}
function itemLabel(item) {
  const tradeable = item.id !== 995;
  const label = document.createElement('span'), icon = document.createElement('span'), image = document.createElement('img'), name = document.createElement(tradeable ? 'a' : 'span');
  label.className = 'item-label';
  if (tradeable) {
    name.href = 'https://prices.runescape.wiki/' + game.market + '/item/' + item.id;
    name.target = '_blank'; name.rel = 'noopener noreferrer';
  }
  icon.className = 'item-icon'; icon.setAttribute('aria-hidden', 'true');
  image.alt = ''; image.width = 28; image.height = 28; image.loading = 'eager'; image.decoding = 'async'; image.referrerPolicy = 'no-referrer';
  image.onload = () => icon.classList.add('loaded');
  image.onerror = () => image.remove();
  image.src = 'https://secure.runescape.com/m=itemdb_' + game.iconMarket + '/obj_sprite.gif?id=' + item.id;
  name.textContent = item.name; icon.append(image); label.append(icon, name);
  return label;
}
function editedHoldings() {
  return holdings.map(holding => ({ ...holding }));
}
function persistPortfolio(changes = {}, quotes = market, includeHistory = true) {
  const proposal = { ...currentPortfolio(), ...changes };
  const next = portfolioStore.commit({ [game.id]: includeHistory ? withPortfolioSnapshot(proposal, quotes) : proposal }).portfolios[game.id];
  ({ holdings, flips, balances, legacyInvestmentGP, history, sales, prefs } = next);
  usingExample = false; $('exampleNotice').hidden = true;
}
function savePortfolioData() { persistPortfolio({}, market, false); }
function savePortfolio(changes = {}) { persistPortfolio(changes); queueBackup(); render(); renderTrades(); renderMarketSummary(); }
function createHolding(item, invested, buyPrice = null) {
  const automatic = item.id !== 995;
  const quote = automatic ? marketValuation(cachedTrades(item.id, market), Date.now()/1000, market?.valuations?.[item.id] ?? { unit: item.unit, time: item.tradeTime, method: item.method }) : null;
  return { id: item.id, name: item.name, category: invested ? INVESTMENTS : ownedCategory(item.id, game.id), quantity: 1,
    unit: automatic ? quote.unit : 1, automatic, cost: buyPrice,
    ...(quote?.time ? { tradeTime: quote.time, method: quote.method } : {}) };
}
function addItem(item, invested, buyPrice = null, details = {}) {
  try {
    if (hasHolding(holdings, item.id, invested)) throw Error(item.name + ' is already tracked in this section');
    if (buyPrice !== null && (!Number.isSafeInteger(buyPrice) || buyPrice < 0)) throw Error('Use nonnegative whole GP for cost per item');
    const holding = { ...createHolding(item, invested, buyPrice), ...details };
    if (holding.id === 995) { holding.unit = 1; holding.automatic = false; }
    if (!Number.isSafeInteger(holding.quantity) || holding.quantity < 0 || !(holding.automatic && holding.unit === null) && (!Number.isSafeInteger(holding.unit) || holding.unit < 0)) throw Error('Use nonnegative whole GP and quantities');
    const next = [holding, ...editedHoldings()];
    if (!Number.isSafeInteger(holding.quantity * holding.unit) || !Number.isSafeInteger(total(next))) throw Error('Total too large');
    savePortfolio({ holdings: next }); renderEditor();
    if ($('holdingFilter')?.value !== 'all') showHoldingGroup(invested ? 'invested' : 'owned');
    searchItems('holdings');
    status(item.name + ' added to ' + (invested ? 'Invested' : 'Owned'));
    return true;
  } catch (e) { status(e.message); }
}
function moveHolding(index) {
  try {
    const copy = editedHoldings(), item = copy[index], invested = !isInvested(item), destination = invested ? 'Invested' : 'Owned';
    if (hasHolding(copy, item.id, invested)) throw Error(item.name + ' is already in ' + destination + '. Edit the two quantities to reallocate it.');
    if (invested) {
      item.ownedCategory = item.category; item.category = INVESTMENTS;
    } else {
      item.category = item.ownedCategory ?? ownedCategory(item.id, game.id); delete item.ownedCategory;
    }
    savePortfolio({ holdings: copy }); renderEditor(); searchItems('holdings');
    status(item.name + ' moved to ' + destination);
  } catch (e) { status(e.message); }
}
function removeItem(index) {
  try {
    const copy = editedHoldings(), item = copy[index];
    if (!item) throw Error('Holding unavailable');
    copy.splice(index, 1);
    savePortfolio({ holdings: copy });
    removedHistory.push({ item, index, isSell: false });
    renderEditor(); searchItems('holdings');
    $('undoRemove').hidden = false; status(item.name + ' removed');
  } catch (e) { status(e.message); }
}
function sellHolding(index, quantity = null, input = null, channel = 'ge') {
  try {
    const copy = editedHoldings(), holding = copy[index];
    if (!holding || holding.id === 995) throw Error('Choose an item to sell');
    quantity ??= holding.quantity;
    if (!Number.isSafeInteger(quantity) || quantity <= 0 || quantity > holding.quantity) throw Error('Use a positive quantity no greater than the holding quantity');
    if (input === null) return;
    if (!/^\d+$/.test(String(input).trim())) throw Error('Use nonnegative whole GP for the sale price');
    const price = Number(input), amounts = saleAmounts({ game: game.id, id: holding.id, price, quantity, channel }), amount = amounts.net;
    const costAmount = holding.cost == null ? null : holding.cost * quantity;
    if (costAmount !== null && !Number.isSafeInteger(costAmount)) throw Error('Cost amount too large');
    const partial = quantity < holding.quantity;
    if (partial) copy[index] = { ...holding, quantity: holding.quantity - quantity };
    else copy.splice(index, 1);
    const cash = copy.find(h => h.id === 995 && !isInvested(h)), createdCash = !cash && amount > 0;
    if (cash) {
      if (!Number.isSafeInteger(cash.quantity + amount)) throw Error('Total too large');
      cash.quantity += amount;
    } else if (amount > 0) copy.push({ id: 995, name: 'Coins', category: ownedCategory(995, game.id), quantity: amount, unit: 1, automatic: false });
    if (!Number.isSafeInteger(total(copy))) throw Error('Total too large');
    const sale = { saleId: crypto.randomUUID(), date: new Date().toISOString(), id: holding.id, name: holding.name, category: holding.category, quantity, price, cost: holding.cost ?? null, tax: amounts.tax, channel };
    savePortfolio({ holdings: copy, sales: [...sales, sale] });
    removedHistory.push({ item: { ...holding, quantity }, index, isSell: true, amount, createdCash, partial, saleId: sale.saleId });
    renderEditor(); searchItems('holdings');
    $('undoRemove').hidden = false;
    const profit = costAmount === null ? '' : ` · ${gp(Math.abs(amount - costAmount))} GP ${amount >= costAmount ? 'profit' : 'loss'}`;
    status(`${holding.name} sold · ${amount.toLocaleString('en-US')} GP net · ${amounts.tax.toLocaleString('en-US')} GP tax${profit}`);
    return true;
  } catch (e) { status(e.message); return false; }
}
function editedFlips() {
  return readFlips(flips.map(item => ({ ...item })));
}
function saveFlips(positions) {
  if (!Number.isSafeInteger(total(holdings, positions))) throw Error('Total too large');
  persistPortfolio({ flips: positions });
  queueBackup(); render(); renderTrades(); renderMarketSummary();
}
function addFlip(item, quantity = 1) {
  if (flips.some(flip => flip.id === item.id)) return;
  try {
    const positions = editedFlips();
    positions.unshift({ id: item.id, name: item.name, quantity, buy: null, target: null });
    saveFlips(readFlips(positions)); renderFlips(); searchItems('flipping');
    status(item.name + ' added to active flips');
    return true;
  } catch (e) { status(e.message); }
}
function removeFlip(index) {
  try {
    const positions = editedFlips();
    const [item] = positions.splice(index, 1);
    saveFlips(positions);
    removedFlip = { item, index };
    renderFlips(); searchItems('flipping');
    status(item.name + ' removed from active flips');
  } catch (e) { status(e.message); }
}
function reorderItems(type, from, to) {
  try {
    const items = type === 'flip' ? editedFlips() : editedHoldings();
    items.splice(to, 0, items.splice(from, 1)[0]);
    if (type === 'flip') { saveFlips(items); renderFlips(); }
    else { savePortfolio({ holdings: items }); renderEditor(); }
    status('Item order saved locally');
    return true;
  } catch (error) { status(error.message); return false; }
}
function setupItemReorder(row, index, type, name) {
  row.dataset.orderIndex = index;
  row.tabIndex = 0; row.setAttribute('role', 'group'); row.setAttribute('aria-label', name);
  let pointer = null, target = null, ghost = null, startX = 0, startY = 0, grabX = 0, grabY = 0;
  let siblings = [], layout = new Map(), projected = [];
  let holdTimer = null, touch = null, suppressClick = false;
  let scrollFrame = null, lastPoint = null, lastScrollAt = 0;
  function clear() {
    cancelAnimationFrame(scrollFrame); scrollFrame = null; lastPoint = null; lastScrollAt = 0;
    document.removeEventListener('pointermove', mouseMove); document.removeEventListener('pointerup', mouseUp); document.removeEventListener('pointercancel', mouseCancel);
    clearTimeout(holdTimer); holdTimer = null; touch = null;
    row.classList.remove('dragging', 'drop-target', 'reorder-pressed'); siblings.forEach(item => { item.style.transform = ''; });
    ghost?.remove(); pointer = null; target = null; ghost = null;
  }
  const start = event => {
    if (event.button !== 0 || !event.isPrimary) return;
    row.classList.add('reorder-pressed');
    const bounds = row.getBoundingClientRect(); grabX = event.clientX - bounds.left; grabY = event.clientY - bounds.top;
    siblings = [...row.parentElement.children].filter(item => item.classList.contains('holding')); projected = siblings;
    layout = new Map(siblings.map(item => { const bounds = item.getBoundingClientRect(); return [item, { top: bounds.top + scrollY, height: bounds.height }]; }));
    pointer = event.pointerId; startX = event.clientX; startY = event.clientY;
  };
  function autoScroll(now) {
    scrollFrame = null;
    if (!ghost || !lastPoint) return;
    const bounds = row.parentElement.getBoundingClientRect(), navigation = document.querySelector('.app-nav');
    const nav = navigation && getComputedStyle(navigation).position === 'fixed' ? navigation.getBoundingClientRect() : null;
    const bottom = nav?.height ? Math.min(innerHeight, nav.top) : innerHeight;
    const { clientX: x, clientY: y } = lastPoint;
    const direction = y < 64 ? -1 : y > bottom - 64 ? 1 : 0;
    if (!direction || x < bounds.left || x > bounds.right || (direction < 0 ? bounds.top >= 12 : bounds.bottom <= bottom - 12)) { lastScrollAt = 0; return; }
    if (direction < 0 ? scrollY <= 0 : scrollY >= document.documentElement.scrollHeight - innerHeight - 1) { lastScrollAt = 0; return; }
    const elapsed = lastScrollAt ? Math.min(now - lastScrollAt, 32) : 16;
    lastScrollAt = now;
    window.scrollBy(0, direction * elapsed * .6);
    move(lastPoint);
  }
  const move = event => {
    if (pointer !== event.pointerId) return;
    if (event.pointerType !== 'touch' && event.buttons === 0) { clear(); return; }
    if (!ghost && Math.hypot(event.clientX - startX, event.clientY - startY) < 6) return;
    if (!ghost) {
      if (event.pointerType !== 'touch') row.setPointerCapture(pointer);
      suppressClick = true;
      ghost = row.cloneNode(true); ghost.classList.remove('dragging', 'drop-target', 'reorder-pressed'); ghost.classList.add('reorder-ghost');
      ghost.removeAttribute('id'); ghost.querySelectorAll('[id]').forEach(element => element.removeAttribute('id'));
      ghost.querySelectorAll('input').forEach((input, i) => { const original = row.querySelectorAll('input')[i]; input.value = original.value; input.checked = original.checked; });
      ghost.style.width = Math.min(row.getBoundingClientRect().width, innerWidth - 24) + 'px';
      ghost.inert = true; ghost.setAttribute('aria-hidden', 'true'); document.body.append(ghost); row.classList.add('dragging');
    }
    lastPoint = { pointerId: event.pointerId, pointerType: event.pointerType, buttons: event.buttons, clientX: event.clientX, clientY: event.clientY };
    if (scrollFrame === null) scrollFrame = requestAnimationFrame(autoScroll);
    ghost.style.left = Math.max(12, Math.min(event.clientX - grabX, innerWidth - ghost.offsetWidth - 12)) + 'px';
    ghost.style.top = Math.max(12, Math.min(event.clientY - grabY, innerHeight - ghost.offsetHeight - 12)) + 'px';
    const bounds = row.parentElement.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right) {
      target = null; projected = siblings; row.classList.remove('drop-target'); siblings.forEach(item => { item.style.transform = ''; }); return;
    }
    const pointerY = event.clientY + scrollY;
    const others = siblings.filter(item => item !== row);
    let slot = others.findIndex(item => {
      const bounds = layout.get(item);
      return pointerY < bounds.top + (bounds.top < layout.get(row).top ? bounds.height / 2 : 0);
    });
    if (slot < 0) slot = others.length;
    projected = [...others]; projected.splice(slot, 0, row);
    target = siblings[slot] === row ? null : siblings[slot];
    row.classList.toggle('drop-target', !!target);
    let top = layout.get(siblings[0]).top;
    projected.forEach(item => { const original = layout.get(item); item.style.transform = `translateY(${top - original.top}px)`; top += original.height; });
  };
  const finish = event => {
    if (pointer !== event.pointerId) return;
    const to = target?.dataset.orderIndex, parent = row.parentElement;
    const positions = projected.map(item => item.getBoundingClientRect().top);
    clear();
    if (to !== undefined && reorderItems(type, index, Number(to))) {
      const items = [...parent.children].filter(item => item.classList.contains('holding'));
      items.forEach((item, i) => { const delta = positions[i] - item.getBoundingClientRect().top; item.style.transition = 'none'; item.style.transform = `translateY(${delta}px)`; });
      parent.getBoundingClientRect();
      requestAnimationFrame(() => items.forEach(item => { item.style.transition = ''; item.style.transform = ''; }));
    }
  };
  const editing = target => target.closest('input,textarea,select,button,summary,[contenteditable]') || target.closest('label')?.querySelector('input[type="checkbox"],input[type="radio"]');
  const mouseMove = event => { if (event.pointerType !== 'touch') move(event); };
  const mouseUp = event => { if (event.pointerType !== 'touch') finish(event); };
  const mouseCancel = event => { if (event.pointerType !== 'touch' && pointer === event.pointerId) clear(); };
  row.onpointerdown = event => {
    if (event.pointerType === 'touch' || editing(event.target)) return;
    suppressClick = false; start(event);
    document.addEventListener('pointermove', mouseMove); document.addEventListener('pointerup', mouseUp); document.addEventListener('pointercancel', mouseCancel);
  };
  row.onpointercancel = row.onlostpointercapture = event => { if (event.pointerType !== 'touch') clear(); };
  row.ondragstart = event => event.preventDefault();
  row.addEventListener('click', event => { if (suppressClick) { event.preventDefault(); event.stopPropagation(); suppressClick = false; } }, true);
  row.addEventListener('touchstart', event => {
    if (event.touches.length !== 1 || editing(event.target)) { clear(); return; }
    suppressClick = false;
    const point = event.touches[0]; touch = { id: point.identifier, x: point.clientX, y: point.clientY };
    holdTimer = setTimeout(() => { if (touch) start({ pointerId: touch.id, clientX: touch.x, clientY: touch.y, pointerType: 'touch', button: 0, isPrimary: true }); }, 250);
  }, { passive: true });
  row.addEventListener('touchmove', event => {
    if (!touch) return;
    if (event.touches.length !== 1) { clear(); return; }
    const point = event.touches[0];
    if (pointer === null) { if (Math.hypot(point.clientX - touch.x, point.clientY - touch.y) > 8) clear(); return; }
    if (!event.cancelable) { clear(); return; }
    event.preventDefault();
    move({ pointerId: touch.id, clientX: point.clientX, clientY: point.clientY, pointerType: 'touch' });
  }, { passive: false });
  row.addEventListener('touchend', () => { if (touch && pointer !== null) finish({ pointerId: touch.id }); else clear(); }, { passive: true });
  row.addEventListener('touchcancel', clear, { passive: true });
  row.oncontextmenu = event => { if (touch || ghost) event.preventDefault(); };
  row.onkeydown = event => {
    if (event.target !== row) return;
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const sibling = event.key === 'ArrowUp' ? row.previousElementSibling : row.nextElementSibling;
    if (!sibling?.dataset.orderIndex) return;
    const parent = row.parentElement, to = Number(sibling.dataset.orderIndex);
    if (reorderItems(type, index, to)) parent.querySelector(`[data-order-index="${to}"]`)?.focus();
  };
}
function quoteDetails(item) {
  const list = document.createElement('dl'); list.className = 'quote-details';
  for (const side of ['Instant buy', 'Instant sell']) {
    const cell = document.createElement('div'), label = document.createElement('dt'), value = document.createElement('dd');
    label.textContent = side; value.dataset.tradeSide = side;
    cell.append(label, value); list.append(cell);
  }
  updateQuoteDetails(list, item); return list;
}
function updateQuoteDetails(row, item) {
  const trades = cachedTrades(item.id, market);
  for (const price of row.querySelectorAll('[data-trade-side]')) {
    const trade = trades.find(trade => trade.side === price.dataset.tradeSide);
    price.textContent = trade ? trade.unit.toLocaleString('en-US') + ' GP' + (trade.time < Date.now()/1000 - MAX_QUOTE_AGE ? ' · stale' : '') : 'Unavailable';
    price.title = trade ? trade.unit.toLocaleString('en-US') + ' GP · ' + tradeTimeFormat.format(new Date(trade.time * 1000)) : '';
  }
}
function renderFlips() {
  const box = $('flipEditor'); box.replaceChildren();
  $('undoFlipRemove').hidden = !removedFlip;
  if (!flips.length) box.append(emptyMessage('No active flips. Add a flip to get started.'));
  flips.forEach((flip, index) => {
    const row = positionRow(flip, index, 'flip'); row.append(quoteDetails(flip));
    const note = document.createElement('small'); note.className = 'holding-price-note'; row.append(note);
    box.append(row); setupItemReorder(row, index, 'flip', flip.name);
  });
  updateFlipPrices();
}
function updateFlipPrices() {
  const rows = $('flipEditor').children;
  flips.forEach((flip, index) => {
    const valuation = flipValuation(flip), note = rows[index].querySelector('.holding-price-note');
    rows[index].querySelector('.position-value').textContent = valuation.unit === null ? 'Unavailable' : gp(valuation.unit * flip.quantity) + ' GP';
    note.textContent = valuationIssue(valuation); note.classList.toggle('has-issue', !!note.textContent);
    updateQuoteDetails(rows[index], flip);
  });
}
function renderTrades() {
  const box = $('recentTradeRows'); box.replaceChildren();
  const names = new Map([...holdings, ...flips].map(item => [item.id, item]));
  const reports = recentTrades(names.keys(), market);
  $('recentTradeStatus').hidden = reports.length > 0;
  $('recentTradeStatus').textContent = names.size ? 'No saved quotes at 1,000 GP or more per item.' : 'Add holdings or flips to see recent quotes.';
  box.hidden = !reports.length;
  for (const report of reports) {
    const row = document.createElement('li'), date = new Date(report.time * 1000), description = document.createElement('span'), time = document.createElement('time');
    row.className = 'trade-report';
    time.dateTime = date.toISOString(); time.textContent = tradeTimeFormat.format(date);
    description.append(report.side + ' · ', time);
    const quote = document.createElement('span'), price = document.createElement('strong'), unit = document.createElement('small');
    price.className = 'position-value'; price.textContent = report.unit.toLocaleString('en-US') + ' GP'; price.title = report.unit.toLocaleString('en-US') + ' GP per item';
    unit.className = 'muted'; unit.textContent = 'per item'; quote.className = 'quote-amount'; quote.append(price, unit);
    row.append(itemRow(names.get(report.id), description, quote)); box.append(row);
  }
}
function highlight(i) {
  const entry = chartEntries[i], t = total();
  document.querySelectorAll('#pie .slice').forEach(slice => slice.classList.toggle('muted', !!entry && Number(slice.dataset.i) !== i));
  document.querySelectorAll('#legend .row').forEach(row => row.classList.toggle('active', Number(row.dataset.i) === i));
  $('centerValue').textContent = entry ? pct(entry.value, t).toFixed(1) + '%' : gp(t);
  $('centerLabel').textContent = entry ? entry.label : 'Total wealth';
  $('centerGP').textContent = entry ? gp(entry.value) + ' GP' : 'GP';
  $('chartSelection').hidden = !entry;
}
function toggleSelection(i) {
  selected = selected === i ? -1 : i;
  highlight(selected);
}
function clearSelection() {
  selected = -1;
  highlight(selected);
}
function interact(el, i) {
  el.dataset.i = i; el.setAttribute('tabindex', '0'); el.setAttribute('role', 'button');
  el.addEventListener('pointermove', e => {
    if (e.pointerType === 'mouse' && (e.movementX || e.movementY || (lastX !== null && (lastX !== e.clientX || lastY !== e.clientY)))) highlight(i);
    lastX = e.clientX; lastY = e.clientY;
  });
  el.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') highlight(selected); });
  el.addEventListener('click', () => toggleSelection(i));
  el.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleSelection(i); }
    if (e.key === 'Escape') clearSelection();
  });
  el.addEventListener('blur', () => { if (selected < 0) highlight(-1); });
}
function render() {
  const values = portfolioValues(holdings, tradingCapital(flips, market), game.id), t = values.total;
  $('totalWealth').textContent = (unpricedPositions() ? '≥ ' : '') + gp(t) + ' GP';
  const svg = $('pie'), legend = $('legend'), ns = 'http://www.w3.org/2000/svg';
  chartEntries = buildChartEntries(holdings, values, chartHoldingLimit, game.id);
  svg.replaceChildren(); legend.replaceChildren();
  let angle = -Math.PI / 2;
  const point = (r, x) => [170 + r * Math.cos(x), 170 + r * Math.sin(x)].join(' ');
  chartEntries.forEach(({ label, value, color, details, group }, i) => {
    const sweep = value / t * Math.PI * 2, gap = Math.min(.009, sweep / 4), start = angle + gap, end = angle + sweep - gap;
    const largeArc = end - start > Math.PI ? 1 : 0, percent = pct(value, t).toFixed(1) + '%';
    const slice = document.createElementNS(ns, 'path');
    slice.setAttribute('d', ['M', point(150, start), 'A 150 150 0', largeArc, '1', point(150, end), 'L', point(87, end), 'A 87 87 0', largeArc, '0', point(87, start), 'Z'].join(' '));
    slice.setAttribute('fill', color);
    slice.setAttribute('class', 'slice');
    slice.setAttribute('aria-label', [label, gp(value), 'GP', percent].join(' '));
    interact(slice, i); svg.append(slice);
    angle += sweep;

    const row = document.createElement('div');
    row.className = 'row';
    row.innerHTML = '<span class="dot"></span><span class="legend-label"></span><span class="amount"></span><span class="pct"></span>';
    const [dot, name, amount, share] = row.children;
    dot.style.background = color; name.textContent = label; amount.textContent = gp(value); share.textContent = percent;
    if (group === 'owned') {
      const index = holdings.findIndex(item => !isInvested(item) && item.name === label && item.unit * item.quantity === value);
      if (index >= 0) row.dataset.quoteHoldingIndex = index;
    }
    if (details?.length) {
      const summary = document.createElement('span');
      summary.className = 'legend-details muted';
      for (const item of details) {
        const line = document.createElement('span'), itemName = document.createElement('span'), itemAmount = document.createElement('span');
        itemName.textContent = item.label; itemAmount.textContent = gp(item.value);
        const index = holdings.findIndex(holding => isInvested(holding) === (label === 'Investments') && holding.name === item.label && holding.unit * holding.quantity === item.value);
        if (index >= 0) line.dataset.quoteHoldingIndex = index;
        line.append(itemName, itemAmount); summary.append(line);
      }
      row.append(summary);
    }
    interact(row, i); legend.append(row);
  });
  clearSelection();
  renderHoldingQuoteStatus();
  $('tradingCapital').textContent = gp(values.trading) + ' GP';
  const stats = [['Owned items', values.owned], ['Cash & trading', values.cash + values.trading], ['Investments', values.investments]];
  $('metrics').innerHTML = stats.map(([name, value]) => '<div class="metric"><small>' + name + '</small><strong>' + gp(value) + '</strong><small>' + pct(value, t).toFixed(1) + '% of wealth</small></div>').join('');
  renderHistory();
}
function valuationIssue(value) {
  if (value.unit === null) return 'Price unavailable · excluded from total';
  if (value.status === 'stale') return 'Stale price · using last known value';
  if (value.status === 'saved') return 'Live quote unavailable · using saved price';
  return '';
}
function holdingQuoteIssue(holding) {
  if (!holding.automatic) return '';
  const valuation = marketValuation(cachedTrades(holding.id, market), Date.now()/1000, { unit: holding.unit, time: holding.tradeTime, method: holding.method });
  return valuationIssue(valuation) || (failedRefreshAt !== null ? 'Refresh failed · using saved price' : '');
}
function editorPriceDetail(holding) {
  const costDetail = holding.cost == null || holding.id === 995 ? '' : ` · Cost basis: ${gp(holding.cost)} GP/item` + (holding.unit === null ? '' : ` · Price vs cost: ${gp(holding.unit - holding.cost)} GP/item`);
  if (!holding.automatic) return (holding.id === 995 ? '1 GP per coin' : 'Manual price') + costDetail;
  const saved = holding.unit ? 'Saved price: ' + gp(holding.unit) + ' GP' : 'No saved price';
  const issue = holdingQuoteIssue(holding);
  if (issue) return saved + ' · ' + issue + costDetail;
  if (holding.tradeTime) return new Date(holding.tradeTime * 1000).toLocaleString() + ' · ' + (holding.method || 'Market quote') + costDetail;
  return (holding.unit ? saved + ' · waiting for a Wiki quote' : 'Waiting for a Wiki trade price') + costDetail;
}
function renderHoldingQuoteStatus() {
  holdings.forEach((holding, index) => {
    const detail = $('longterm').querySelector(`[data-holding-index="${index}"] .holding-price-note`);
    if (detail) { updateQuoteDetails(detail.parentElement, holding); detail.textContent = editorPriceDetail(holding); detail.classList.toggle('has-issue', !!holdingQuoteIssue(holding)); }
  });
  for (const row of $('legend').querySelectorAll('[data-quote-holding-index]')) {
    const holding = holdings[Number(row.dataset.quoteHoldingIndex)];
    let note = row.querySelector(':scope > .holding-quote-note');
    if (!holdingQuoteIssue(holding)) { note?.remove(); continue; }
    if (!note) { note = document.createElement('small'); note.className = 'holding-quote-note'; row.append(note); }
    note.textContent = editorPriceDetail(holding);
  }
}
function updateEditorPrice(index, previousUnit, holding) {
  // Refresh saved read-only values without touching any dialog draft.
  const row = $('longterm').querySelector('[data-holding-index="' + index + '"]');
  if (row) updatePositionSummary(row, holding);
}
function renderEditor() {
  const box = $('holdingsList'), filter = $('holdingFilter').value;
  box.replaceChildren();
  holdings.forEach((holding, index) => {
    const group = isInvested(holding) ? 'invested' : 'owned';
    if (filter !== 'all' && filter !== group) return;
    const row = positionRow(holding, index, 'holding'); row.dataset.holdingIndex = index;
    if (holding.id !== 995) row.append(quoteDetails(holding));
    const detail = document.createElement('small'); detail.className = 'holding-price-note muted';
    detail.textContent = editorPriceDetail(holding); detail.classList.toggle('has-issue', !!holdingQuoteIssue(holding)); row.append(detail);
    box.append(row); setupItemReorder(row, index, 'holding', holding.name + ' · ' + (isInvested(holding) ? 'Invested' : 'Owned'));
  });
  if (!box.hasChildNodes()) box.append(emptyMessage(filter === 'all' ? 'No holdings yet. Add an item to get started.' : 'No ' + filter + ' items. Add an item to get started.'));
}
function holdingBadge(item) {
  const badge = document.createElement('small'); badge.className = 'holding-kind';
  badge.dataset.group = isInvested(item) ? 'invested' : 'owned'; badge.textContent = isInvested(item) ? 'Invested' : 'Owned'; return badge;
}
function holdingQuantity(item) { return item.quantity.toLocaleString() + (item.unit === null ? ' · Price unavailable' : ' × ' + gp(item.unit) + ' GP'); }
function emptyMessage(text) {
  const p = document.createElement('p'); p.className = 'muted empty-state'; p.textContent = text; return p;
}
function updatePositionSummary(row, item) {
  row.querySelector('.position-summary').replaceChildren(holdingQuantity(item), ' ', holdingBadge(item));
  row.querySelector('.position-value').textContent = item.unit === null ? 'Unavailable' : gp(item.quantity * item.unit) + ' GP';
}
function itemRow(item, quantity, value, actions = null) {
  const row = document.createElement('span'), identity = document.createElement('span'), summary = document.createElement('span'), amount = document.createElement('span');
  row.className = 'item-row'; identity.className = 'position-identity'; summary.className = 'position-summary muted'; amount.className = 'position-amount';
  summary.append(quantity); identity.append(itemLabel(item), summary);
  if (typeof value === 'string') {
    const total = document.createElement('strong'); total.className = 'position-value'; total.textContent = value; amount.append(total);
  } else amount.append(value);
  row.append(identity, amount, actions ?? document.createElement('span')); return row;
}
function overflowMenu(name, entries) {
  const menu = document.createElement('details'), trigger = document.createElement('summary'), list = document.createElement('span');
  menu.className = 'item-actions'; menu.setAttribute('name', 'item-actions'); trigger.className = 'overflow-trigger edit-position';
  trigger.textContent = '⋯'; trigger.setAttribute('role', 'button'); trigger.setAttribute('aria-label', 'Actions for ' + name); list.className = 'overflow-options';
  trigger.setAttribute('aria-expanded', 'false');
  for (const entry of entries) {
    const button = document.createElement('button'); button.type = 'button'; button.textContent = entry.label;
    if (entry.ariaLabel) button.setAttribute('aria-label', entry.ariaLabel);
    if (entry.danger) button.className = 'danger';
    button.onclick = () => { menu.open = false; trigger.focus(); entry.run(); };
    list.append(button);
  }
  menu.append(trigger, list);
  menu.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); menu.open = false; trigger.focus(); } });
  menu.addEventListener('toggle', () => {
    trigger.setAttribute('aria-expanded', String(menu.open));
    if (!menu.open) return;
    menu.classList.remove('opens-up');
    list.style.maxHeight = '';
    const viewport = window.visualViewport, navigation = document.querySelector('.app-nav');
    const navTop = navigation && getComputedStyle(navigation).position === 'fixed' ? navigation.getBoundingClientRect().top : innerHeight;
    const bottom = Math.min(navTop, viewport ? viewport.offsetTop + viewport.height : innerHeight) - 8;
    const bounds = list.getBoundingClientRect(), anchor = trigger.getBoundingClientRect();
    const top = (viewport?.offsetTop ?? 0) + 8;
    const above = Math.max(0, anchor.top - top - 4), below = Math.max(0, bottom - anchor.bottom - 4);
    const opensUp = bounds.height > below && above > below;
    menu.classList.toggle('opens-up', opensUp);
    list.style.maxHeight = Math.floor(opensUp ? above : below) + 'px';
  });
  return menu;
}
function positionRow(item, index, type) {
  const row = document.createElement('div'); row.className = 'holding position-row' + (type === 'flip' ? ' flip-row' : ''); row.dataset.positionIndex = index;
  const entries = [{ label: 'Edit', ariaLabel: 'Edit ' + item.name, run: () => editPosition(type, index) }];
  if (type === 'holding') {
    if (item.id !== 995) entries.push({ label: 'Record sale', ariaLabel: 'Record sale of ' + item.name, run: () => saleDialog(index) });
    entries.push({ label: 'Move to ' + (isInvested(item) ? 'Owned' : 'Invested'), run: () => { moveHolding(index); positionFocus(type, index, item)()?.focus(); } });
  }
  entries.push({ label: 'Remove', ariaLabel: 'Remove ' + item.name, danger: true, run: () => {
    if (type === 'flip') removeFlip(index); else removeItem(index);
    positionFocus(type, index, item)()?.focus();
  } });
  const quantity = type === 'flip' ? item.quantity.toLocaleString() + ' items' : holdingQuantity(item);
  const unit = type === 'flip' ? flipValuation(item).unit : item.unit;
  const value = unit === null ? 'Unavailable' : gp(unit * item.quantity) + ' GP';
  row.append(itemRow(item, quantity, value, overflowMenu(item.name, entries)));
  if (type === 'holding') row.querySelector('.position-summary').append(' ', holdingBadge(item));
  return row;
}
function numberField(parent, text, value, { optional = false, readonly = false, min = 0, max } = {}) {
  const label = document.createElement('label'), input = document.createElement('input');
  label.textContent = text; input.type = 'number'; input.min = min; input.step = '1'; input.value = value ?? '';
  input.required = !optional; input.readOnly = readonly; input.inputMode = 'numeric';
  if (max != null) input.max = max;
  label.append(input); parent.append(label); return input;
}
function whole(input, label, optional = false) {
  if (optional && input.value === '') return null;
  const value = input.valueAsNumber;
  if (!Number.isSafeInteger(value) || value < 0) throw Error('Use nonnegative whole values for ' + label);
  return value;
}
function positionFocus(type, index, item) {
  const box = type === 'flip' ? $('flipEditor') : $('holdingsList');
  return () => box.querySelector('[data-position-index="' + index + '"] .overflow-trigger') ?? $(type === 'flip' ? 'addFlip' : 'addHolding');
}
function editPosition(type, index, draft = null) {
  const adding = draft !== null, item = draft ?? (type === 'flip' ? flips : holdings)[index];
  const content = document.createElement('div'), fields = document.createElement('div'); fields.className = 'fields';
  const quantity = numberField(fields, 'Quantity', item.quantity);
  let unit, cost, automatic;
  if (type === 'holding') {
    unit = numberField(fields, 'Unit price (GP)', item.unit, { readonly: item.id === 995 || item.automatic });
    if (item.id !== 995) {
      const label = document.createElement('label'); label.className = 'check'; automatic = document.createElement('input');
      automatic.type = 'checkbox'; automatic.checked = !!item.automatic; label.append(automatic, 'Automatic Wiki pricing');
      content.append(label);
      automatic.onchange = () => { unit.readOnly = automatic.checked; if (automatic.checked) unit.value = createHolding(item, isInvested(item)).unit ?? ''; };
      cost = numberField(fields, 'Cost per item (GP, optional)', item.cost, { optional: true });
    }
  }
  content.prepend(fields);
  content.append(emptyMessage(type === 'holding' ? editorPriceDetail(item) : 'Trading capital uses the latest buy/sell midpoint, or single available quote, × quantity.'));
  const actions = document.createElement('div'); actions.className = 'editor-actions';
  const action = (text, handler, danger = false) => {
    const button = document.createElement('button'); button.type = 'button'; button.textContent = text;
    if (danger) button.className = 'danger'; button.onclick = handler; actions.append(button);
  };
  if (adding) action('Back to search', () => searchDialog(type === 'flip' ? 'flipping' : 'holdings'));
  content.append(actions);
  openDialog({ title: (adding ? 'Add ' : 'Edit ') + item.name, content,
    submitLabel: adding ? (type === 'flip' ? 'Add flip' : 'Add item') : 'Save changes',
    returnFocus: adding ? $(type === 'flip' ? 'addFlip' : 'addHolding') : positionFocus(type, index, item), onSubmit() {
    const count = whole(quantity, 'quantity');
    if (type === 'flip') {
      if (adding) { if (!addFlip(item, count)) throw Error($('status').textContent); }
      else { const next = editedFlips(); next[index].quantity = count; saveFlips(readFlips(next)); renderFlips(); }
    } else {
      const next = editedHoldings(), quoted = automatic?.checked ? createHolding(item, isInvested(item)) : null;
      const price = quoted ? quoted.unit : whole(unit, 'unit price');
      const basis = cost ? whole(cost, 'cost', true) : item.cost ?? null;
      if (adding) {
        if (!addItem(item, isInvested(item), basis, { quantity: count, unit: price, automatic: !!automatic?.checked })) throw Error($('status').textContent);
        return;
      }
      next[index] = { ...next[index], quantity: count, unit: price, automatic: !!automatic?.checked, cost: basis };
      if (quoted) { next[index].tradeTime = quoted.tradeTime; next[index].method = quoted.method; }
      if (!Number.isSafeInteger(count * price) || !Number.isSafeInteger(total(next))) throw Error('Total too large');
      savePortfolio({ holdings: next }); renderEditor();
    }
    if (!adding) status(item.name + ' saved locally');
  } });
}
function throwDialogError(message) {
  const error = document.querySelector('.app-dialog .dialog-error'); error.textContent = message; error.hidden = false;
}
function saleDialog(index) {
  const holding = holdings[index], content = document.createElement('div');
  const quantity = numberField(content, 'Quantity sold', holding.quantity, { min: 1, max: holding.quantity });
  const price = numberField(content, 'Sale price per item (GP)', holding.unit);
  const directLabel = document.createElement('label'), direct = document.createElement('input');
  directLabel.className = 'check'; direct.type = 'checkbox'; directLabel.append(direct, 'Direct player trade (tax-free)'); content.append(directLabel);
  const preview = document.createElement('dl'); preview.className = 'sales-values sale-preview'; preview.setAttribute('aria-live', 'polite');
  preview.innerHTML = '<div><dt class="muted">Gross proceeds</dt><dd data-sale-gross></dd></div><div><dt class="muted">GE tax</dt><dd data-sale-tax></dd></div><div><dt class="muted">Net proceeds</dt><dd data-sale-net></dd></div>';
  content.append(preview);
  const updatePreview = () => {
    let amounts;
    try {
      if (!quantity.validity.valid || !price.validity.valid) throw Error('Invalid sale');
      amounts = saleAmounts({ game: game.id, id: holding.id, price: whole(price, 'sale price'), quantity: whole(quantity, 'quantity sold'), channel: direct.checked ? 'direct' : 'ge' });
    } catch { amounts = null; }
    for (const key of ['gross', 'tax', 'net']) preview.querySelector('[data-sale-' + key + ']').textContent = amounts ? amounts[key].toLocaleString('en-US') + ' GP' : '—';
  };
  quantity.oninput = price.oninput = direct.onchange = updatePreview; updatePreview();
  content.append(emptyMessage(holding.cost == null ? 'Cost basis unknown. Proceeds are added to Owned Coins.' : 'Cost: ' + gp(holding.cost) + ' GP/item. Proceeds are added to Owned Coins.'));
  openDialog({ title: 'Sell ' + holding.name, content, submitLabel: 'Record sale', returnFocus: positionFocus('holding', index, holding), onSubmit() {
    const count = whole(quantity, 'quantity sold'); whole(price, 'sale price');
    if (!sellHolding(index, count, price.value, direct.checked ? 'direct' : 'ge')) throw Error($('status').textContent);
  } });
}
function searchDialog(view) {
  const content = document.createElement('div'), form = document.createElement('form');
  form.innerHTML = '<label for="itemSearch">Search RuneScape items</label><div class="search-fields"><input id="itemSearch" type="search" placeholder="Item name or ID" autocomplete="off"><button type="submit">Search</button></div>';
  if (view === 'holdings') {
    form.insertAdjacentHTML('beforeend', '<label for="holdingDestination">Add to</label><select id="holdingDestination"><option value="invested">Invested</option><option value="owned">Owned</option></select>');
    form.querySelector('select').value = addToInvestments() ? 'invested' : 'owned';
    form.querySelector('select').onchange = () => searchItems(view);
  }
  const input = form.querySelector('input'); input.dataset.view = view;
  input.oninput = () => searchItems(view); form.onsubmit = event => { event.preventDefault(); searchItems(view); };
  const message = emptyMessage('Search the Wiki catalog by name or ID.'); message.id = 'searchStatus'; message.setAttribute('role', 'status');
  const results = document.createElement('div'); results.id = 'searchResults'; content.append(form, message, results);
  openDialog({ title: view === 'flipping' ? 'Add active flip' : 'Add tracked item', content,
    returnFocus: $(view === 'flipping' ? 'addFlip' : 'addHolding') });
}
$('addHolding').onclick = () => searchDialog('holdings');
$('addFlip').onclick = () => searchDialog('flipping');
function renderSales() {
  const rows = $('salesRows'), summary = $('salesSummary');
  const from = $('salesFrom').value, to = $('salesTo').value, invalidRange = from && to && from > to;
  const fieldText = value => value ? value.slice(5, 7) + '/' + value.slice(8, 10) + '/' + value.slice(0, 4) : 'mm/dd/yyyy';
  $('salesFromText').textContent = fieldText(from);
  $('salesToText').textContent = fieldText(to);
  const dateLabel = value => new Date(value + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  $('salesDateLabel').textContent = invalidRange ? 'Check dates'
    : from && to ? (from === to ? dateLabel(from) : `${dateLabel(from)} \u2013 ${dateLabel(to)}`)
    : from ? 'From ' + dateLabel(from) : to ? 'Through ' + dateLabel(to) : 'All time';
  if (from || to) { $('salesRange').value = 'custom'; $('salesDateFilter').hidden = false; }
  const rangeStatus = $('salesRangeStatus');
  rangeStatus.hidden = !invalidRange;
  rangeStatus.textContent = invalidRange ? 'Choose an end date on or after the start date.' : '';
  const visible = invalidRange ? [] : sales.filter(sale => {
    const date = new Date(sale.date);
    const day = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
    return (!from || day >= from) && (!to || day <= to);
  });
  rows.replaceChildren(); summary.replaceChildren();
  rows.hidden = summary.hidden = visible.length === 0;
  $('salesEmpty').hidden = !!invalidRange || visible.length > 0;
  $('salesEmpty').textContent = sales.length ? 'No sales in this date range.' : 'No sales yet. Use a holding’s actions to record a sale.';
  const money = value => value === null ? 'Unknown' : gp(value) + ' GP';
  const profit = value => value > 0 ? '+' + money(value) : money(value);
  const roi = (value, unknown = false) => value === null ? (unknown ? 'Unknown' : 'N/A') : value.toFixed(1) + '%';
  function details(parent, entries, className = 'sales-values') {
    const list = document.createElement('dl'); list.className = className;
    for (const [label, value, result] of entries) {
      const cell = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd');
      dt.className = 'muted'; dt.textContent = label; dd.textContent = value;
      if (result != null) dd.dataset.result = result > 0 ? 'gain' : result < 0 ? 'loss' : 'neutral';
      cell.append(dt, dd); list.append(cell);
    }
    parent.append(list);
  }
  const totals = salesSummary(visible);
  details(summary, [['Realized profit / loss', profit(totals.profit), totals.profit], ['Overall ROI', roi(totals.roi, totals.profit === null), totals.roi], ['Total received', money(totals.proceeds)], ['Sales', visible.length.toLocaleString()]], 'sales-totals');
  for (const sale of visible.sort((a, b) => Date.parse(b.date) - Date.parse(a.date))) {
    const row = document.createElement('li'), disclosure = document.createElement('details'), heading = document.createElement('summary'), identity = document.createElement('span'), time = document.createElement('time'), note = document.createElement('span');
    row.className = 'sales-row'; disclosure.className = 'sale-details';
    time.dateTime = sale.date; time.textContent = new Date(sale.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); time.title = new Date(sale.date).toLocaleString();
    note.className = 'muted'; note.textContent = `${sale.quantity.toLocaleString()} \u00d7 ${gp(sale.price)} GP/item \u00b7 ${isInvested(sale) ? 'Invested' : 'Owned'}` + (sale.channel ? ' · ' + (sale.channel === 'direct' ? 'Direct trade' : 'Grand Exchange') : '');
    const deleteSale = () => {
      if (!confirm(`Delete this sale of ${sale.name} from sales history? This cannot be undone. Holdings and Coins will stay unchanged.`)) return;
      try {
        const remaining = sales.filter(entry => entry.saleId !== sale.saleId);
        persistPortfolio({ sales: remaining }, market, false);
        queueBackup(); renderSales(); status('Sale deleted from history');
      } catch (error) { status('Could not delete sale: ' + error.message); }
    };
    const values = saleValues(sale);
    const result = document.createElement('span'), proceeds = document.createElement('strong'), outcome = document.createElement('small');
    result.className = 'sales-result'; proceeds.textContent = money(values.proceeds); outcome.textContent = profit(values.profit) + (values.profit === null ? ' profit' : ' P/L');
    if (values.profit !== null) outcome.dataset.result = values.profit > 0 ? 'gain' : values.profit < 0 ? 'loss' : 'neutral';
    proceeds.className = 'position-value';
    identity.append(sale.quantity.toLocaleString() + ' sold · ', time); result.append(proceeds, outcome);
    heading.append(itemRow(sale, identity, result)); disclosure.append(heading, note);
    const proceedsDetails = Object.hasOwn(sale, 'tax') ? [['Gross proceeds', money(sale.price * sale.quantity)], ['GE tax', money(sale.tax)], ['Net proceeds', money(values.proceeds)]] : [['Sale total', money(values.proceeds)]];
    details(disclosure, [...proceedsDetails, ['Total cost', money(values.cost)], ['Profit / loss', profit(values.profit), values.profit], ['ROI', roi(values.roi, values.cost === null), values.roi]]);
    const actions = overflowMenu(sale.name, [
      { label: 'View details', run: () => { disclosure.open = true; heading.focus(); } },
      { label: 'Delete sale', ariaLabel: 'Delete sale of ' + sale.name + ' on ' + time.textContent, danger: true, run: deleteSale }
    ]);
    row.append(disclosure, actions);
    rows.append(row);
  }
}
$('salesFrom').onchange = $('salesTo').onchange = renderSales;
$('salesFrom').oninput = $('salesTo').oninput = renderSales;
function openSalesDatePicker(input) {
  // Resolve the newly revealed field's layout before the native picker reads its anchor.
  input.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const bounds = input.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  try { input.showPicker?.(); } catch { /* Leave focus unchanged so an unavailable picker does not select a date segment. */ }
}
$('salesFrom').onclick = $('salesTo').onclick = event => openSalesDatePicker(event.currentTarget);
$('clearSalesFilter').onclick = () => {
  $('salesFrom').value = $('salesTo').value = ''; $('salesRange').value = 'all'; $('salesDateFilter').hidden = true; renderSales();
};
$('salesRange').onchange = () => {
  if ($('salesRange').value === 'all') $('clearSalesFilter').onclick();
  else { $('salesDateFilter').hidden = false; openSalesDatePicker($('salesFrom')); }
};
function renderHistory() {
  renderSales();
  const svg = $('historyChart'), rows = $('historyRows'), ns = 'http://www.w3.org/2000/svg';
  svg.replaceChildren(); rows.replaceChildren();
  const summary = $('historySummary'), empty = $('historyEmpty');
  $('historyTotal').textContent = (unpricedPositions() ? '≥ ' : '') + gp(total()) + ' GP';
  summary.removeAttribute('data-result');
  if (history.length < 2) {
    summary.textContent = history.length ? 'First snapshot · ' + history[0].date : 'No snapshots yet';
    empty.textContent = 'More snapshots are needed to show your wealth trend. Open the tracker on another day to build your history.';
    empty.hidden = false; svg.setAttribute('hidden', ''); rows.parentElement.hidden = true; return;
  }
  empty.hidden = true;
  svg.removeAttribute('hidden'); rows.parentElement.hidden = false;
  const first = history[0], last = history.at(-1), change = last.value - first.value;
  const percent = first.value ? ' (' + (change > 0 ? '+' : '') + (change / first.value * 100).toFixed(1) + '%)' : '';
  summary.textContent = (change > 0 ? '+' : '') + gp(change) + ' GP' + percent + ' since ' + first.date;
  summary.dataset.result = change > 0 ? 'gain' : change < 0 ? 'loss' : 'neutral';
  if (unpricedPositions()) { summary.textContent = 'Valuation incomplete · trend shows complete recorded snapshots'; summary.dataset.result = 'neutral'; }
  const values = history.map(entry => entry.value), min = Math.min(...values), max = Math.max(...values);
  const span = max - min || Math.max(max * .01, 1);
  const points = values.map((value, index) => [history.length === 1 ? 340 : 76 + index / (history.length - 1) * 540, 196 - (value - min) / span * 164]);
  function shape(tag, attrs, text) {
    const node = document.createElementNS(ns, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    if (text != null) node.textContent = text;
    svg.append(node); return node;
  }
  shape('title', {}, 'Daily wealth from ' + first.date + ' to ' + last.date);
  shape('desc', {}, summary.textContent + '. Range: ' + gp(min) + ' to ' + gp(max) + ' GP. Exact recent values are listed under Recent snapshots.');
  for (const [y, value] of [[32, max], [114, min + (max - min) / 2], [196, min]]) {
    shape('line', { x1: 76, x2: 616, y1: y, y2: y, class: 'chart-grid' });
    shape('text', { x: 64, y: y + 4, 'text-anchor': 'end' }, gp(value));
  }
  if (history.length > 1) {
    shape('polygon', { points: [[76,196], ...points, [616,196]].map(point => point.join(',')).join(' '), fill: 'currentColor', opacity: '.08' });
    shape('polyline', { points: points.map(point => point.join(',')).join(' '), fill: 'none', stroke: 'currentColor', 'stroke-width': 3, 'stroke-linejoin': 'round', 'vector-effect': 'non-scaling-stroke' });
  }
  shape('circle', { cx: points.at(-1)[0], cy: points.at(-1)[1], r: 4, fill: 'currentColor' });
  shape('text', { x: 76, y: 228 }, first.date);
  if (history.length > 1) shape('text', { x: 616, y: 228, 'text-anchor': 'end' }, last.date);
  history.slice(-10).reverse().forEach(entry => {
    const row = document.createElement('div'), date = document.createElement('span'), value = document.createElement('strong');
    row.className = 'hist'; date.textContent = entry.date; value.textContent = entry.value.toLocaleString('en-US') + ' GP';
    row.append(date, value); rows.append(row);
  });
}
const currentPortfolio = () => ({ holdings, flips, balances, legacyInvestmentGP, history, sales, prefs });
const savedPortfolios = () => ({ rs3: savedPortfolio('rs3'), osrs: savedPortfolio('osrs') });
function backupFile(portfolios = { ...savedPortfolios(), [game.id]: currentPortfolio() }) {
  return new File([JSON.stringify({ portfolios }, null, 2)], 'rs3-portfolio-backup.json', { type: 'application/json' });
}
const isPublishedTracker = usesSharedBackup(location);
const previewFile = !isPublishedTracker && typeof navigator.storage?.getDirectory === 'function'
  ? async (create = true) => (await navigator.storage.getDirectory()).getFileHandle('rs3-preview-backup.json', { create })
  : null;
const serializeBackup = () => {
  const portfolios = savedPortfolios();
  return portfolios.rs3 || portfolios.osrs ? JSON.stringify({ portfolios }, null, 2) : null;
};
const isBackupEditing = () => !!document.querySelector('.app-dialog[open],.holding.reorder-pressed,.holding.dragging') ||
  !!document.activeElement?.matches('input,textarea,[contenteditable="true"]');
const queueFileBackup = portfolioWriter.writable && (isPublishedTracker || previewFile)
  ? setupBackupAutosave({
    serialize: serializeBackup, restore: restoreBackup, previewFile, canAutoRestore: () => !isBackupEditing()
  })
  : () => { };
const oneDriveBackup = portfolioWriter.writable ? setupOneDriveBackup({
  serialize: serializeBackup,
  validate(text) {
    for (const [id, portfolio] of Object.entries(backupPortfolios(JSON.parse(text)))) validatePortfolio(portfolio, id);
  },
  restore: restoreBackup,
  isEditing: isBackupEditing
}) : { queue() {}, async start() {} };
if (!portfolioWriter.writable) $('oneDriveConnect').disabled = true;
const queueBackup = () => { if (portfolioWriter.writable) { queueFileBackup(); oneDriveBackup.queue(); } };
function downloadBackup(file) {
  const url = URL.createObjectURL(file), link = document.createElement('a');
  link.href = url; link.download = file.name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  if (usingExample) savePortfolioData();
  $('backupStatus').textContent = 'Download started. Move the file to OneDrive to update your shared backup.';
}
async function saveBackup() {
  let file = backupFile();
  const message = $('backupStatus');
  $('export').disabled = true;
  message.textContent = '';
  try {
    if (previewFile || typeof window.showSaveFilePicker === 'function') {
      const handle = previewFile ? await previewFile() : await window.showSaveFilePicker({ ...backupPickerOptions, suggestedName: file.name });
      const local = backupPortfolios(JSON.parse(await file.text()));
      const other = game.id === 'rs3' ? 'osrs' : 'rs3';
      if (!local[other]) {
        const existing = await handle.getFile();
        let saved;
        if (existing.size) { try { saved = backupPortfolios(JSON.parse(await existing.text())); } catch { } }
        if (saved?.[other]) file = backupFile({ ...savedPortfolios(), ...saved, ...local });
      }
      const writable = await handle.createWritable();
      try {
        await writable.write(file);
        await writable.close();
      } catch (e) {
        await writable.abort().catch(() => { });
        throw e;
      }
      message.textContent = previewFile ? 'Test backup saved in this browser.' : 'Backup saved to your selected file.';
    } else if (typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file] });
      message.textContent = 'Check OneDrive for the updated backup before switching devices.';
    } else {
      downloadBackup(file);
    }
    if (usingExample) savePortfolioData();
  } catch (e) {
    if (e.name === 'AbortError') message.textContent = 'Backup save canceled.';
    else message.textContent = previewFile ? 'Could not save the test backup in this browser.' : 'Could not save the backup here. Try Download a copy, then move it to OneDrive.';
  } finally {
    $('export').disabled = false;
  }
}
if (isPublishedTracker || previewFile) {
  $('backupWrites').hidden = false;
  $('export').onclick = saveBackup;
}
if (isPublishedTracker) {
  $('backupHelp').hidden = false;
  $('downloadBackup').onclick = () => downloadBackup(backupFile());
} else {
  $('localBackupNotice').hidden = false;
  $('sharedBackupIntro').hidden = true;
  $('sharedAutosaveInfo').hidden = true;
  $('downloadBackup').hidden = true;
  if (previewFile) {
    $('export').textContent = 'Save test backup';
    $('autoBackupHeading').textContent = 'Test autosave';
    $('restoreAutoBackup').textContent = 'Restore linked test backup';
    $('restorePreviewBackup').hidden = false;
    $('restorePreviewBackup').onclick = async () => {
      try {
        const handle = await previewFile(false);
        restoreBackup(await (await handle.getFile()).text());
        $('backupStatus').textContent = 'Test backup restored.';
      } catch (error) {
        $('backupStatus').textContent = error.name === 'NotFoundError' ? 'Save a test backup first.' : error.message;
      }
    };
  } else $('localBackupNotice').textContent = 'This browser can restore a JSON backup. Test saving requires browser storage.';
}
function validatePortfolio(x, id) {
  return validatePortfolioData(x, id, id === game.id ? market : load(gameKey('market', id), null));
}
function replacePortfolio(portfolio) {
  ({ holdings, flips, balances, legacyInvestmentGP, history, sales = [], prefs } = portfolio);
  removedHistory = []; removedFlip = null; $('undoRemove').hidden = true;
}
function saveReplacement(message, proposal = currentPortfolio()) {
  const next = portfolioStore.commit({ [game.id]: proposal }).portfolios[game.id];
  replacePortfolio(next); usingExample = false; $('exampleNotice').hidden = true;
  openPortfolio({ persist: false }); queueBackup(); searchItems('holdings'); searchItems('flipping'); status(message);
}
function restoreBackup(text) {
  const portfolios = Object.fromEntries(Object.entries(backupPortfolios(JSON.parse(text))).map(([id, data]) => [id, validatePortfolio(data, id)]));
  const committed = portfolioStore.commit(portfolios);
  if (portfolios[game.id]) {
    replacePortfolio(committed.portfolios[game.id]); usingExample = false; $('exampleNotice').hidden = true;
    openPortfolio({ persist: false });
    searchItems('holdings'); searchItems('flipping'); status('Portfolio imported · saved locally');
  } else {
    status(trackerGame(Object.keys(portfolios)[0]).name + ' portfolio restored · switch games to view it');
  }
  queueBackup();
  return serializeBackup();
}
async function loadExample() {
  try {
    const response = await fetch('./example-portfolio.json');
    if (!response.ok) throw Error('Example portfolio unavailable');
    const example = backupPortfolios(await response.json())[game.id];
    if (!usingExample) return;
    replacePortfolio(validatePortfolio(example, game.id));
  } catch {
    if (!usingExample) return;
    openPortfolio();
    status('Example portfolio unavailable · you can restore a backup under Settings');
    return;
  }
  $('exampleNotice').hidden = false;
  openPortfolio();
}
async function restore(e) {
  try {
    const file = e.target.files[0];
    if (file) restoreBackup(await file.text());
  } catch (e) { status(e.message); } finally { e.target.value = ''; }
}
const backupInput = $('import'), backupPicker = $('pickBackup');
backupInput.onchange = restore;
const chooseBackup = () => backupInput.click();
backupPicker.onclick = chooseBackup;
if (typeof window.showOpenFilePicker === 'function') {
  backupPicker.onclick = async () => {
    backupPicker.disabled = true;
    try {
      const file = await pickBackupFile(options => window.showOpenFilePicker(options));
      if (file) restoreBackup(await file.text());
    } catch (error) {
      if (error.name === 'AbortError') return;
      if (error.name === 'SecurityError' || error.name === 'NotAllowedError') {
        backupPicker.onclick = chooseBackup; backupPicker.focus();
        status('Choose file again to open the backup picker.');
      } else status(error.message);
    } finally {
      backupPicker.disabled = false;
    }
  };
}
$('clearPortfolio').onclick = () => {
  if ($('clearPortfolio').disabled) return;
  if (!usingExample && !confirm('Clear all holdings, active flips, balances, sales, and wealth history?')) return;
  try { saveReplacement('Portfolio cleared · add items under Long-term Holdings or Active Flips', validatePortfolio({ holdings: [] }, game.id)); }
  catch (error) { status(error.message); }
};
$('undoFlipRemove').onclick = () => {
  if (!removedFlip) return;
  try {
    const { item, index } = removedFlip;
    if (flips.some(flip => flip.id === item.id)) throw Error('This item is already tracked under Flipping');
    const positions = editedFlips(); positions.splice(index, 0, item);
    saveFlips(positions); removedFlip = null;
    renderFlips(); searchItems('flipping'); status(item.name + ' restored to active flips');
  } catch (e) { status(e.message); }
};
$('undoRemove').onclick = () => {
  try {
    const removed = removedHistory.at(-1);
    if (!removed) return;
    const copy = editedHoldings(), holding = removed.item;
    const existing = copy.find(h => h.id === holding.id && isInvested(h) === isInvested(holding));
    if (existing && (!removed.isSell || !removed.partial)) throw Error('This item is already tracked in that section');
    if (removed.isSell && removed.amount > 0) {
      const cashIndex = copy.findIndex(h => h.id === 995 && !isInvested(h)), cash = copy[cashIndex];
      if (!cash || cash.quantity < removed.amount) throw Error('Not enough Coins to undo this sale');
      cash.quantity -= removed.amount;
      if (removed.createdCash && cash.quantity === 0) copy.splice(cashIndex, 1);
    }
    if (existing) {
      if (!Number.isSafeInteger(existing.quantity + holding.quantity)) throw Error('Quantity too large');
      existing.quantity += holding.quantity;
    } else copy.splice(removed.index, 0, { ...holding });
    if (!Number.isSafeInteger(total(copy))) throw Error('Total too large');
    savePortfolio({ holdings: copy, sales: removed.isSell ? sales.filter(sale => sale.saleId !== removed.saleId) : sales });
    removedHistory.pop();
    renderEditor(); searchItems('holdings');
    $('undoRemove').hidden = removedHistory.length === 0;
    status(removed.isSell ? 'Sale undone; item restored and sale amount deducted' : 'Item restored');
  } catch (e) { status(e.message); }
};
const tabs = document.querySelectorAll('#app button[data-page]');
document.addEventListener('click', event => {
  document.querySelectorAll('.item-actions[open]').forEach(menu => { if (!menu.contains(event.target)) menu.open = false; });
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
const isTradingPage = page => ['flipping', 'longterm', 'trades'].includes(page);
function showPage(page) {
  const trading = isTradingPage(page);
  $('trading').hidden = !trading;
  document.querySelectorAll('.item-actions[open]').forEach(menu => { menu.open = false; });
  for (const button of tabs) {
    const active = button.dataset.page === page || (trading && button.dataset.page === 'trading');
    button.classList.toggle('selected', active);
    if (button.hasAttribute('aria-pressed')) button.setAttribute('aria-pressed', String(active));
    else if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  pages.forEach(section => section.hidden = section.id !== page);
}
const previousPage = sessionStorage.getItem('rs3-current-page');
const savedPage = previousPage === 'alerts' ? 'settings' : previousPage === 'holdings' ? 'longterm' : previousPage === 'trades' && sessionStorage.getItem('rs3-trade-group') === 'holding' ? 'longterm' : previousPage;
sessionStorage.removeItem('rs3-trade-group');
const initialPage = pages.some(section => section.id === savedPage) ? savedPage : 'dashboard';
showPage(initialPage);
sessionStorage.setItem('rs3-current-page', initialPage);
tabs.forEach(tab => tab.onclick = () => {
  const page = tab.dataset.page === 'trading' ? 'trades' : tab.dataset.page;
  showPage(page);
  sessionStorage.setItem('rs3-current-page', page);
  window.scrollTo(0, 0);
});
let pullStart = null, pullDistance = 0;
const pullRefresh = $('pullRefresh');
function settlePull() { document.documentElement.classList.remove('pulling'); document.documentElement.style.removeProperty('--pull-offset'); }
function cancelPull() { pullStart = null; pullDistance = 0; pullRefresh.hidden = true; settlePull(); }
document.addEventListener('touchstart', event => {
  if (document.documentElement.classList.contains('dialog-open')) { cancelPull(); return; }
  if (event.touches.length !== 1) { cancelPull(); return; }
  if (busy || scrollY > 0 || !matchMedia('(pointer:coarse)').matches || event.target.closest('input,textarea,select,[contenteditable="true"],.overflow-options')) { cancelPull(); return; }
  pullStart = { x: event.touches[0].clientX, y: event.touches[0].clientY }; pullDistance = 0;
}, { passive: true });
document.addEventListener('touchmove', event => {
  if (document.documentElement.classList.contains('dialog-open')) { cancelPull(); return; }
  if (!pullStart) return;
  if (event.defaultPrevented) { cancelPull(); return; }
  if (event.touches.length !== 1 || scrollY > 0 || !event.cancelable) { cancelPull(); return; }
  const dx = Math.abs(event.touches[0].clientX - pullStart.x), dy = event.touches[0].clientY - pullStart.y;
  if (!pullDistance && Math.hypot(dx, dy) < 10) return;
  if (dy < 0 || (!pullDistance && dx > dy)) { cancelPull(); return; }
  if (dy < 10) return;
  event.preventDefault();
  pullDistance = dy;
  document.documentElement.classList.add('pulling');
  document.documentElement.style.setProperty('--pull-offset', Math.min(dy * .5, 120) + 'px');
  pullRefresh.textContent = dy >= 72 ? 'Release to refresh' : 'Pull down to refresh'; pullRefresh.hidden = false;
}, { passive: false });
document.addEventListener('touchend', () => {
  if (document.documentElement.classList.contains('dialog-open')) { cancelPull(); return; }
  const refreshNow = pullStart && pullDistance >= 72;
  pullStart = null; pullDistance = 0;
  settlePull();
  if (!refreshNow) { pullRefresh.hidden = true; return; }
  pullRefresh.textContent = 'Refreshing…';
  refresh().finally(() => { pullRefresh.hidden = true; });
}, { passive: true });
document.addEventListener('touchcancel', cancelPull, { passive: true });
function checkForAppUpdate() {
  if (!navigator.onLine || document.hidden) return;
  if (appUpdateCheck) return appUpdateCheck;
  appUpdateCheck = (async () => {
    try {
      const response = await fetch('./', { cache: 'no-cache' });
      if (!response.ok) return;
      const page = new DOMParser().parseFromString(await response.text(), 'text/html');
      const script = page.querySelector('script[type="module"][src]')?.getAttribute('src');
      if (script) {
        const latest = new URL(script, response.url || location.href), current = new URL(import.meta.url);
        if (latest.pathname === current.pathname && Number(latest.searchParams.get('v')) > Number(current.searchParams.get('v'))) $('appUpdateNotice').hidden = false;
      }
    } catch { } finally { appUpdateCheck = null; }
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
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkForAppUpdate(); });
const gameMode = $('gameMode');
gameMode.value = game.id;
const nextGame = trackerGame(game.id === 'rs3' ? 'osrs' : 'rs3');
$('gameModeLabel').textContent = game.id === 'rs3' ? 'RS3' : 'Old School';
gameMode.setAttribute('aria-label', game.name + ' portfolio. Switch to ' + nextGame.name);
gameMode.title = 'Switch to ' + nextGame.name;
document.title = game.tag + ' Wealth Tracker';
$('wikiSource').href = 'https://' + game.wiki + '/w/RuneScape:Real-time_Prices';
$('highAlchLink').href = 'https://prices.runescape.wiki/' + game.market + '/alchemy';
gameMode.onclick = () => {
  gameMode.disabled = true;
  save('rs3-game', nextGame.id);
  const url = new URL(location.href);
  url.searchParams.set('game', nextGame.id);
  location.assign(url);
};
const chartLimitInput = $('chartHoldingLimit');
chartLimitInput.value = chartHoldingLimit;
chartLimitInput.onchange = () => {
  const limit = chartLimitInput.valueAsNumber;
  if (!Number.isSafeInteger(limit) || limit < 0) { chartLimitInput.value = chartHoldingLimit; return; }
  chartHoldingLimit = limit;
  save('rs3-chart-holding-limit', limit);
  render();
};
$('pie').addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') highlight(selected); });
$('pie').addEventListener('pointermove', e => { if (!e.target.classList.contains('slice') && e.pointerType === 'mouse') highlight(selected); });
$('pie').addEventListener('click', e => { if (!e.target.classList.contains('slice')) clearSelection(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(e => status('Offline setup failed: ' + e.message));
if (usingExample) loadExample();
else {
  if (!Number.isSafeInteger(total())) market = null;
  openPortfolio();
}
setInterval(() => { if (!$('app').hidden) refresh() }, 300000);
oneDriveBackup.start();
