import { backupPickerOptions, backupPortfolios, pickBackupFile, setupBackupAutosave, usesSharedBackup } from './backup-autosave.js?v=80';
import { prepareAppUpdate } from './app-updates.js?v=55';
import {
  INVESTMENTS, buildChartEntries, cachedTrades, hasHolding, holdingPriceUpdates, holdingsValue, isInvested, marketQuoteCounts,
  ownedCategory, portfolioValues, priceFromTrade, readFlips, readPortfolio, readSales, recentTrades, reportedTrades, saleValues, salesSummary, trackerGame, tradingCapital
} from './portfolio.js?v=79';

const $ = id => document.getElementById(id);
const addToInvestments = () => ($('holdingDestination')?.value ?? 'invested') === 'invested';
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d } catch { return d } }, save = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const game = trackerGame(new URLSearchParams(location.search).get('game') ?? load('rs3-game', 'rs3'));
const gameKey = (key, id = game.id) => id + '-' + key;
const portfolioKeys = { holdings: 'holdings', flips: 'flips', balances: 'balances', legacyInvestmentGP: 'legacy-investment-gp', history: 'history', sales: 'sales', prefs: 'prefs' };
const portfolioDefaults = { holdings: [], flips: [], balances: [], legacyInvestmentGP: 0, history: [], sales: [], prefs: { percent: 1, minimum: 100, ids: [1044, 1057, 1050] } };
function savedPortfolio(id) {
  if (localStorage.getItem(gameKey('holdings', id)) === null) return null;
  return Object.fromEntries(Object.entries(portfolioKeys).map(([field, key]) => [field, load(gameKey(key, id), portfolioDefaults[field])]));
}
function storePortfolio(portfolio, id) {
  for (const [field, key] of Object.entries(portfolioKeys)) save(gameKey(key, id), portfolio[field]);
}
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
const pct = (v, t) => t ? 100 * v / t : 0;
function status(message) {
  const line = $('status');
  line.textContent = message; line.hidden = !message;
}
function snapshot() {
  if (usingExample) return;
  if (holdings.length || flips.length || history.length) {
    const d = new Date(), key = [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
    history = history.filter(x => x.date !== key).concat({ date: key, value: total() }).slice(-730);
    save(gameKey('history'), history);
  }
  queueBackup();
}
function renderMarketSummary() {
  const { quoted, tracked } = marketQuoteCounts(holdings, flips, market);
  const failed = failedRefreshAt !== null, checked = new Date(market?.at);
  const summary = `${quoted} of ${tracked} quotes ${failed ? 'saved' : 'live'}`;
  const line = $('lastMarketCheck');
  if (Number.isFinite(checked.getTime())) {
    const time = document.createElement('time');
    time.dateTime = checked.toISOString(); time.textContent = checked.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    time.title = checked.toLocaleString();
    line.replaceChildren(summary + ' · Updated ', time);
  } else line.textContent = summary + ' · Not updated yet';
  line.hidden = false;
}
function applyMarket(m, updates) {
  save(gameKey('market'), m);
  market = m;
  for (const [index, holding] of holdings.entries()) {
    const quote = updates[index];
    if (!holding.automatic || !quote) continue;
    const previousUnit = holding.unit;
    holding.unit = quote.unit; holding.tradeTime = quote.time; holding.method = quote.method;
    updateEditorPrice(index, previousUnit, holding);
  }
  if (!usingExample) save(gameKey('holdings'), holdings);
  snapshot(); render();
}
const normalize = s => String(s).toLowerCase().replace(/3rd/g, 'third').replace(/[^a-z0-9]/g, '');
const tradeTimeFormat = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });
async function wiki(path) { const r = await fetch('https://prices.runescape.wiki/api/v2/' + game.market + path, { headers: { Accept: 'application/json', 'Api-User-Agent': 'rs3-wealth-tracker - RS3/OSRS portfolio valuation (+https://github.com/nwturner1/rs3-wealth-tracker)' }, cache: 'no-store', signal: AbortSignal.timeout(15000) }); if (!r.ok) throw Error('Wiki HTTP ' + r.status); return r.json(); }
async function refresh() {
  checkForAppUpdate();
  if (busy) return;
  if (!holdings.length && !flips.length) { renderTrades(); status('Add an item under Holdings or Flipping to check prices'); return; }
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
    const nextMarket = { at: Date.now(), itemTrades };
    const projected = holdings.reduce((s, h, index) => s + (updates[index]?.unit ?? h.unit) * h.quantity, 0) + tradingCapital(flips, nextMarket);
    if (!Number.isSafeInteger(projected)) throw Error('Updated total too large');
    applyMarket(nextMarket, updates); updateFlipPrices(); renderTrades();
    failedRefreshAt = null; status('');
  } catch (e) {
    failedRefreshAt = Date.now();
    status('Live prices unavailable · try refreshing again');
    $('tradeStatus').textContent = 'Refresh failed. Showing saved reports, if available.';
  } finally {
    renderMarketSummary(); renderHoldingQuoteStatus(); busy = false; document.documentElement.dataset.refreshing = 'false';
  }
}
function openPortfolio() {
  const firstOpen = $('app').hidden;
  $('app').hidden = false;
  render(); renderEditor(); renderFlips(); renderTrades(); renderMarketSummary(); snapshot(); renderHistory();
  status(usingExample ? '' : 'Portfolio saved on this device');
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
  const input = $(isFlip ? 'flipSearch' : 'itemSearch');
  const box = $(isFlip ? 'flipSearchResults' : 'searchResults');
  const message = $(isFlip ? 'flipSearchStatus' : 'searchStatus');
  const query = input.value.trim(); box.replaceChildren();
  const term = normalize(query), isId = /^\d+$/.test(query);
  if (!isId && term.length < 2) { message.textContent = 'Enter at least two characters, or an item ID.'; return; }
  message.textContent = 'Searching item catalog…';
  try {
    const items = await itemCatalog();
    if (input.value.trim() !== query) return;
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
        if (isFlip) addFlip(item); else addItem(item, invested);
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
  image.alt = ''; image.width = 28; image.height = 28; image.loading = 'lazy'; image.decoding = 'async'; image.referrerPolicy = 'no-referrer';
  image.onload = () => icon.classList.add('loaded');
  image.onerror = () => image.remove();
  image.src = 'https://secure.runescape.com/m=itemdb_' + game.iconMarket + '/obj_sprite.gif?id=' + item.id;
  name.textContent = item.name; icon.append(image); label.append(icon, name);
  return label;
}
function editedHoldings() {
  const copy = holdings.map((h, i) => {
    const quantity = Number(document.querySelector(`[data-q="${i}"]`).value), unit = h.id === 995 ? 1 : Number(document.querySelector(`[data-u="${i}"]`).value);
    if (!Number.isSafeInteger(quantity) || quantity < 0 || !Number.isSafeInteger(unit) || unit < 0 || !Number.isSafeInteger(quantity * unit)) throw Error('Use nonnegative whole GP and quantities');
    const costInput = document.querySelector(`[data-c="${i}"]`), cost = costInput?.value.trim() ? Number(costInput.value) : null;
    if (cost !== null && (!Number.isSafeInteger(cost) || cost < 0)) throw Error('Use nonnegative whole GP for cost per item');
    return { ...h, quantity, unit, cost, automatic: h.id !== 995 && !!document.querySelector(`[data-a="${i}"]`)?.checked };
  });
  if (!Number.isSafeInteger(total(copy))) throw Error('Total too large');
  return copy;
}
function savePortfolioData() {
  save(gameKey('legacy-investment-gp'), legacyInvestmentGP);
  save(gameKey('holdings'), holdings); save(gameKey('balances'), balances);
  save(gameKey('sales'), sales);
  if (usingExample) {
    save(gameKey('flips'), flips); save(gameKey('history'), history); save(gameKey('prefs'), prefs);
    usingExample = false; $('exampleNotice').hidden = true;
  }
}
function savePortfolio() { savePortfolioData(); snapshot(); render(); renderTrades(); renderMarketSummary(); }
function addItem(item, invested, buyPrice = null) {
  try {
    if (hasHolding(holdings, item.id, invested)) return;
    if (buyPrice !== null && (!Number.isSafeInteger(buyPrice) || buyPrice < 0)) throw Error('Use nonnegative whole GP for cost per item');
    holdings = editedHoldings();
    const automatic = item.id !== 995;
    const trade = automatic ? cachedTrades(item.id, market)[0] : null;
    const q = priceFromTrade(trade);
    const holding = { id: item.id, name: item.name, category: invested ? INVESTMENTS : ownedCategory(item.id, game.id), quantity: 1, unit: automatic ? (q?.unit ?? 0) : 1, automatic, cost: buyPrice };
    if (!Number.isSafeInteger(total() + holding.unit)) throw Error('Total too large');
    if (q) { holding.tradeTime = q.time; holding.method = q.method; }
    holdings.unshift(holding);
    savePortfolio(); renderEditor();
    showHoldingGroup(invested ? 'invested' : 'owned');
    searchItems('holdings');
    status(item.name + ' added to ' + (invested ? 'Invested' : 'Owned') + ' · ' + (automatic && !trade ? 'no Wiki price in the last refresh' : 'quantity 1'));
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
    holdings = copy; savePortfolio(); renderEditor(); searchItems('holdings');
    status(item.name + ' moved to ' + destination);
  } catch (e) { status(e.message); }
}
function removeItem(index) {
  try {
    const copy = editedHoldings(), item = copy[index];
    if (!item) throw Error('Holding unavailable');
    copy.splice(index, 1);
    holdings = copy;
    removedHistory.push({ item, index, isSell: false });
    savePortfolio(); renderEditor(); searchItems('holdings');
    $('undoRemove').hidden = false; status(item.name + ' removed');
  } catch (e) { status(e.message); }
}
function sellHolding(index, quantity = null) {
  try {
    const copy = editedHoldings(), holding = copy[index];
    if (!holding || holding.id === 995) throw Error('Choose an item to sell');
    quantity ??= holding.quantity;
    if (!Number.isSafeInteger(quantity) || quantity <= 0 || quantity > holding.quantity) throw Error('Use a positive quantity no greater than the holding quantity');
    const costNote = holding.cost == null ? '' : `\nCost basis: ${gp(holding.cost)} GP/item. Wiki reference profit/loss: ${gp(holding.unit - holding.cost)} GP/item.`;
    const input = prompt(`Sold ${quantity.toLocaleString()} ${holding.name}. Enter sale price per unit in whole GP.${costNote}`, String(holding.unit));
    if (input === null) return;
    if (!/^\d+$/.test(input.trim())) throw Error('Use nonnegative whole GP for the sale price');
    const price = Number(input), amount = price * quantity;
    if (!Number.isSafeInteger(price) || !Number.isSafeInteger(amount)) throw Error('Sale amount too large');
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
    const sale = { saleId: crypto.randomUUID(), date: new Date().toISOString(), id: holding.id, name: holding.name, category: holding.category, quantity, price, cost: holding.cost ?? null };
    holdings = copy;
    sales.push(sale);
    removedHistory.push({ item: { ...holding, quantity }, index, isSell: true, amount, createdCash, partial, saleId: sale.saleId });
    savePortfolio(); renderEditor(); searchItems('holdings');
    $('undoRemove').hidden = false;
    const profit = costAmount === null ? '' : ` · ${gp(Math.abs(amount - costAmount))} GP ${amount >= costAmount ? 'profit' : 'loss'}`;
    status(`${holding.name} sold for ${gp(amount)} GP${profit}`);
  } catch (e) { status(e.message); }
}
function editedFlips() {
  return readFlips(flips.map((item, i) => {
    const input = $('flipEditor').children[i].querySelector('input');
    if (!input.validity.valid) throw Error('Use nonnegative whole quantities for active flips');
    return { ...item, quantity: input.value === '' ? 0 : input.valueAsNumber };
  }));
}
function saveFlips(positions) {
  if (!Number.isSafeInteger(total(holdings, positions))) throw Error('Total too large');
  flips = positions;
  if (usingExample) savePortfolioData();
  save(gameKey('flips'), flips);
  snapshot(); render(); renderTrades(); renderMarketSummary();
}
function addFlip(item) {
  if (flips.some(flip => flip.id === item.id)) return;
  try {
    const positions = editedFlips();
    positions.unshift({ id: item.id, name: item.name, quantity: 1, buy: null, target: null });
    saveFlips(positions); renderFlips(); searchItems('flipping');
    status(item.name + ' added to active flips');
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
    else { holdings = items; savePortfolio(); renderEditor(); }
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
    const bounds = row.parentElement.getBoundingClientRect(), nav = document.querySelector('.mobile-nav')?.getBoundingClientRect();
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
function renderFlips() {
  const box = $('flipEditor'); box.replaceChildren();
  $('saveFlips').hidden = !flips.length;
  $('undoFlipRemove').hidden = !removedFlip;
  if (!flips.length) {
    const empty = document.createElement('p'); empty.className = 'muted'; empty.textContent = 'No active flips. Search above to add one.'; box.append(empty);
  }
  flips.forEach((flip, index) => {
    const row = document.createElement('div'), heading = document.createElement('div'), remove = document.createElement('button');
    row.className = 'holding flip-row'; heading.className = 'holding-heading';
    remove.type = 'button'; remove.textContent = 'Remove'; remove.setAttribute('aria-label', 'Remove ' + flip.name); remove.onclick = () => removeFlip(index);
    heading.append(itemLabel(flip), remove); row.append(heading);
    row.insertAdjacentHTML('beforeend', `<div class="fields flip-fields">
      <label class="flip-quantity">Quantity<input type="number" min="0" step="1" value="${flip.quantity}"></label>
      <dl class="quote-details">
        <div><dt class="muted">Latest instant sell</dt><dd data-trade-side="Instant sell"></dd></div>
        <div><dt class="muted">Latest instant buy</dt><dd data-trade-side="Instant buy"></dd></div>
      </dl>
    </div>`);
    box.append(row); setupItemReorder(row, index, 'flip', flip.name);
  });
  updateFlipPrices();
}
function updateFlipPrices() {
  const rows = $('flipEditor').children;
  flips.forEach((flip, index) => {
    const trades = cachedTrades(flip.id, market);
    for (const price of rows[index].querySelectorAll('[data-trade-side]')) {
      const trade = trades.find(trade => trade.side === price.dataset.tradeSide);
      price.textContent = trade ? trade.unit.toLocaleString('en-US') + ' GP' : 'Unavailable';
    }
  });
}
function renderTrades() {
  $('tradeStatus').textContent = market?.at ? `Last checked ${new Date(market.at).toLocaleString()}` : 'Refresh the page to check for recent trades.';
  renderTradeGroup('flip', flips, 'No active flips. Add an item under Flipping.');
  renderTradeGroup('holding', holdings, 'No items tracked under Holdings.');
}
function renderTradeGroup(group, items, empty) {
  const box = $(group + 'TradeRows'); box.replaceChildren();
  const names = new Map(items.map(item => [item.id, item]));
  const reports = recentTrades(names.keys(), market);
  $(group + 'TradeStatus').textContent = !items.length ? empty : reports.length ? '' : 'No saved trades at 1,000 GP or more per item.';
  $(group + 'TradeStatus').hidden = reports.length > 0;
  box.hidden = !reports.length;
  for (const report of reports) {
    const row = document.createElement('li'), date = new Date(report.time * 1000);
    row.className = 'trade-report';
    row.append(itemLabel(names.get(report.id)));
    row.insertAdjacentHTML('beforeend', `<dl class="quote-details">
      <div><dt class="muted"></dt><dd></dd></div>
      <div><dt class="muted">Reported time</dt><dd><time></time></dd></div>
    </dl>`);
    row.querySelector('dt').textContent = report.side;
    row.querySelector('dd').textContent = report.unit.toLocaleString('en-US') + ' GP';
    const time = row.querySelector('time');
    time.dateTime = date.toISOString(); time.textContent = tradeTimeFormat.format(date);
    box.append(row);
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
  $('totalWealth').textContent = gp(t) + ' GP';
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
  const stats = [['Total wealth', t], ['Owned items', values.owned], ['Cash & trading', values.cash + values.trading], ['Investments', values.investments]];
  $('metrics').innerHTML = stats.map(([name, value]) => '<div class="metric"><small>' + name + '</small><strong>' + gp(value) + '</strong><small>' + pct(value, t).toFixed(1) + '% of wealth</small></div>').join('');
  renderHistory();
}
function holdingQuoteIssue(holding) {
  if (!holding.automatic) return '';
  if (failedRefreshAt !== null) return 'refresh failed';
  const trade = cachedTrades(holding.id, market)[0];
  if (market?.at && !trade) return 'no Wiki quote available';
  if (trade && trade.time < market.at / 1000 - 7 * 86400) return 'latest trade is over 7 days old';
  return '';
}
function editorPriceDetail(holding) {
  const costDetail = holding.cost == null || holding.id === 995 ? '' : ` · Cost basis: ${gp(holding.cost)} GP/item · Price vs cost: ${gp(holding.unit - holding.cost)} GP/item`;
  if (!holding.automatic) return (holding.id === 995 ? '1 GP per coin' : 'Manual price') + costDetail;
  const saved = holding.unit ? 'Saved price: ' + gp(holding.unit) + ' GP' : 'No saved price';
  const issue = holdingQuoteIssue(holding);
  if (issue) return saved + ' · ' + issue + costDetail;
  if (holding.tradeTime) return new Date(holding.tradeTime * 1000).toLocaleString() + ' · ' + (holding.method || 'Market quote') + costDetail;
  return (holding.unit ? saved + ' · waiting for a Wiki quote' : 'Waiting for a Wiki trade price') + costDetail;
}
function renderHoldingQuoteStatus() {
  holdings.forEach((holding, index) => {
    const detail = $('holdings').querySelector(`[data-holding-index="${index}"] small`);
    if (detail) detail.textContent = editorPriceDetail(holding);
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
  const row = $('holdings').querySelector(`[data-holding-index="${index}"]`), unit = row?.querySelector('[data-u]');
  if (!unit || unit.valueAsNumber !== previousUnit || !row.querySelector('[data-a]')?.checked) return;
  unit.value = holding.unit;
  row.querySelector('small').textContent = editorPriceDetail(holding);
}
function renderEditor() {
  const owned = $('editor'), invested = $('investedEditor');
  owned.replaceChildren(); invested?.replaceChildren();
  holdings.forEach((h, i) => {
    const el = document.createElement('div'), heading = document.createElement('div'), name = itemLabel(h), remove = document.createElement('button'); el.className = 'holding'; heading.className = 'holding-heading';
    el.dataset.holdingIndex = i;
    const actions = document.createElement('details'), trigger = document.createElement('summary'), menu = document.createElement('div'), move = document.createElement('button'), destination = isInvested(h) ? 'Owned' : 'Invested';
    actions.className = 'holding-actions'; actions.open = false; actions.setAttribute('name', 'holding-actions');
    trigger.textContent = 'Actions'; trigger.setAttribute('aria-label', 'Actions for ' + h.name); menu.className = 'holding-action-menu';
    actions.append(trigger, menu);
    actions.onkeydown = event => { if (event.key === 'Escape') { actions.open = false; trigger.focus(); } };
    move.type = 'button'; move.textContent = 'Move to ' + destination; move.setAttribute('aria-label', 'Move ' + h.name + ' to ' + destination); move.onclick = () => { actions.open = false; moveHolding(i); };
    if (h.id !== 995) {
      const sold = document.createElement('button');
      sold.type = 'button'; sold.textContent = 'Sold'; sold.setAttribute('aria-label', 'Record sale of ' + h.name); sold.onclick = () => { actions.open = false; sellHolding(i); }; menu.append(sold);
    }
    remove.type = 'button'; remove.textContent = 'Remove'; remove.setAttribute('aria-label', 'Remove ' + h.name); remove.onclick = () => { actions.open = false; removeItem(i); }; menu.append(move, remove); heading.append(name, actions); el.append(heading);
    el.insertAdjacentHTML('beforeend', `<div class="fields"><label>Quantity<input type="number" min="0" step="1" data-q="${i}" value="${h.quantity}"></label><label>Unit GP<input type="number" min="0" step="1" data-u="${i}" value="${h.unit}" ${h.id === 995 ? 'readonly' : ''}></label></div>${h.id !== 995 ? `<label class="check"><input type="checkbox" data-a="${i}" ${h.automatic ? 'checked' : ''}>Automatic Wiki pricing</label>` : ''}`);
    if (h.id !== 995) el.insertAdjacentHTML('beforeend', `<label>Cost per item (GP, optional)<input type="number" min="0" step="1" data-c="${i}" value="${h.cost ?? ''}"></label>`);
    const detail = document.createElement('small'); detail.className = 'muted'; detail.textContent = editorPriceDetail(h); el.append(detail);
    (isInvested(h) && invested ? invested : owned).append(el); setupItemReorder(el, i, 'holding', h.name);
  });
  for (const [box, label] of [[owned, 'owned'], [invested, 'invested']]) {
    if (box && !box.hasChildNodes()) {
      const empty = document.createElement('p'); empty.className = 'muted'; empty.textContent = 'No ' + label + ' items. Use item search to add one.'; box.append(empty);
    }
  }
}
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
  if (invalidRange) $('salesDateFilter').open = true;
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
  $('salesEmpty').textContent = sales.length ? 'No sales in this date range.' : 'No sales recorded yet. Use Sold on a holding to record a sale.';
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
    const row = document.createElement('li'), heading = document.createElement('div'), time = document.createElement('time'), note = document.createElement('span');
    row.className = 'sales-row'; heading.className = 'sales-heading';
    time.dateTime = sale.date; time.textContent = new Date(sale.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); time.title = new Date(sale.date).toLocaleString();
    note.className = 'muted'; note.textContent = `${sale.quantity.toLocaleString()} \u00d7 ${gp(sale.price)} GP/item \u00b7 ${isInvested(sale) ? 'Invested' : 'Owned'}`;
    const actions = document.createElement('div'), remove = document.createElement('button');
    actions.className = 'sales-row-actions'; remove.type = 'button'; remove.textContent = 'Delete';
    remove.setAttribute('aria-label', 'Delete sale of ' + sale.name + ' on ' + time.textContent);
    remove.onclick = () => {
      if (!confirm(`Delete this sale of ${sale.name} from sales history? This cannot be undone. Holdings and Coins will stay unchanged.`)) return;
      try {
        const remaining = sales.filter(entry => entry.saleId !== sale.saleId);
        save(gameKey('sales'), remaining); sales = remaining;
        queueBackup(); renderSales(); status('Sale deleted from history');
      } catch (error) { status('Could not delete sale: ' + error.message); }
    };
    actions.append(time, remove); heading.append(itemLabel(sale), actions); row.append(heading, note);
    const values = saleValues(sale);
    details(row, [['Sale total', money(values.proceeds)], ['Total cost', money(values.cost)], ['Profit / loss', profit(values.profit), values.profit], ['ROI', roi(values.roi, values.cost === null), values.roi]]);
    rows.append(row);
  }
}
$('salesFrom').onchange = $('salesTo').onchange = renderSales;
$('salesFrom').oninput = $('salesTo').oninput = renderSales;
$('salesFrom').onclick = $('salesTo').onclick = event => {
  try { event.currentTarget.showPicker?.(); } catch { /* Native focus still opens the picker where showPicker is unsupported. */ }
};
$('clearSalesFilter').onclick = () => { $('salesFrom').value = $('salesTo').value = ''; renderSales(); };
function renderHistory() { renderSales(); const s = $('historyChart'), ns = 'http://www.w3.org/2000/svg'; s.replaceChildren(); const rows = $('historyRows'); rows.replaceChildren(); if (!history.length) return; const vs = history.map(x => x.value), min = Math.min(...vs), max = Math.max(...vs), span = max - min || Math.max(max * .01, 1), coords = vs.map((v, i) => [history.length === 1 ? 160 : 16 + i / (history.length - 1) * 288, 140 - (v - min) / span * 120]); const p = document.createElementNS(ns, 'polyline'); p.setAttribute('points', coords.map(x => x.join(',')).join(' ')); p.setAttribute('fill', 'none'); p.setAttribute('stroke', '#16803d'); p.setAttribute('stroke-width', '3'); s.append(p); const c = document.createElementNS(ns, 'circle'); c.setAttribute('cx', coords.at(-1)[0]); c.setAttribute('cy', coords.at(-1)[1]); c.setAttribute('r', 4); c.setAttribute('fill', '#16803d'); s.append(c); history.slice(-10).reverse().forEach(h => { const row = document.createElement('div'); row.className = 'hist'; const d = document.createElement('span'), v = document.createElement('strong'); d.textContent = h.date; v.textContent = gp(h.value) + ' GP'; row.append(d, v); rows.append(row); }); }
$('saveHoldings').onclick = () => { try { holdings = editedHoldings(); savePortfolio(); status('Holdings saved locally. Automatic prices update on refresh.') } catch (e) { status(e.message) } };
const currentPortfolio = () => ({ holdings, flips, balances, legacyInvestmentGP, history, sales, prefs });
const savedPortfolios = () => ({ rs3: savedPortfolio('rs3'), osrs: savedPortfolio('osrs') });
function backupFile(portfolios = { ...savedPortfolios(), [game.id]: currentPortfolio() }) {
  return new File([JSON.stringify({ portfolios }, null, 2)], 'rs3-portfolio-backup.json', { type: 'application/json' });
}
const isPublishedTracker = usesSharedBackup(location);
const previewFile = !isPublishedTracker && typeof navigator.storage?.getDirectory === 'function'
  ? async (create = true) => (await navigator.storage.getDirectory()).getFileHandle('rs3-preview-backup.json', { create })
  : null;
const queueBackup = isPublishedTracker || previewFile
  ? setupBackupAutosave({
    serialize: () => {
      const portfolios = savedPortfolios();
      return portfolios.rs3 || portfolios.osrs ? JSON.stringify({ portfolios }, null, 2) : null;
    }, restore: restoreBackup, previewFile
  })
  : () => { };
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
  const restored = readPortfolio(x.holdings, x.balances ?? [], x.legacyInvestmentGP ?? 0, id);
  const restoredFlips = readFlips(x.flips ?? []);
  const quotes = id === game.id ? market : load(gameKey('market', id), null);
  if (!Number.isSafeInteger(holdingsValue(restored.holdings) + tradingCapital(restoredFlips, quotes))) throw Error('Total too large');
  const restoredHistory = Array.isArray(x.history) ? x.history.filter(v => v && /^\d{4}-\d{2}-\d{2}$/.test(v.date) && Number.isSafeInteger(v.value) && v.value >= 0).slice(-730) : [];
  return { ...restored, flips: restoredFlips, history: restoredHistory, sales: readSales(x.sales ?? []), prefs: x.prefs ?? load(gameKey('prefs', id), portfolioDefaults.prefs) };
}
function replacePortfolio(portfolio) {
  ({ holdings, flips, balances, legacyInvestmentGP, history, sales = [], prefs } = portfolio);
  removedHistory = []; removedFlip = null; $('undoRemove').hidden = true;
}
function saveReplacement(message) {
  storePortfolio(currentPortfolio(), game.id); usingExample = false; $('exampleNotice').hidden = true;
  openPortfolio(); searchItems('holdings'); searchItems('flipping'); status(message);
}
function restoreBackup(text) {
  const portfolios = Object.entries(backupPortfolios(JSON.parse(text))).map(([id, data]) => [id, validatePortfolio(data, id)]);
  const active = portfolios.find(([id]) => id === game.id);
  for (const [id, data] of portfolios) { if (id !== game.id) storePortfolio(data, id); }
  if (active) {
    replacePortfolio(active[1]);
    saveReplacement('Portfolio imported · saved locally');
  } else {
    status(trackerGame(portfolios[0][0]).name + ' portfolio restored · switch games to view it');
    queueBackup();
  }
}
async function loadExample() {
  try {
    const response = await fetch('./example-portfolio.json');
    if (!response.ok) throw Error('Example portfolio unavailable');
    const example = backupPortfolios(await response.json())[game.id];
    replacePortfolio(validatePortfolio(example, game.id));
  } catch {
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
  const backupWarning = isPublishedTracker ? ' A linked autosave backup may also be updated.'
    : $('stopAutoBackup').hidden ? '' : ' The test backup may also be updated.';
  if ((!usingExample || !$('stopAutoBackup').hidden) && !confirm('Clear all holdings, active flips, balances, sales, and wealth history?' + backupWarning)) return;
  replacePortfolio(validatePortfolio({ holdings: [] }, game.id));
  saveReplacement('Portfolio cleared · add items under Holdings or Flipping');
};
$('itemSearch').oninput = () => searchItems('holdings'); $('itemSearchForm').onsubmit = e => { e.preventDefault(); searchItems('holdings'); };
$('holdingDestination')?.addEventListener('change', () => { showHoldingGroup($('holdingDestination').value); searchItems('holdings'); });
$('flipSearch').oninput = () => searchItems('flipping'); $('flipSearchForm').onsubmit = e => { e.preventDefault(); searchItems('flipping'); };
$('saveFlips').onclick = () => {
  try { saveFlips(editedFlips()); status('Active flips saved locally'); } catch (e) { status(e.message); }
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
    if (removed.isSell) sales = sales.filter(sale => sale.saleId !== removed.saleId);
    holdings = copy;
    removedHistory.pop();
    savePortfolio(); renderEditor(); searchItems('holdings');
    $('undoRemove').hidden = removedHistory.length === 0;
    status(removed.isSell ? 'Sale undone; item restored and sale amount deducted' : 'Item restored');
  } catch (e) { status(e.message); }
};
const tabs = document.querySelectorAll('#app button[data-page]');
const pages = [...document.querySelectorAll('#app .page')];
const holdingGroupButtons = document.querySelectorAll('[data-holding-group]');
function showHoldingGroup(group) {
  $('investedHoldings').hidden = group !== 'invested';
  $('ownedHoldings').hidden = group !== 'owned';
  $('holdingDestination').value = group;
  for (const button of holdingGroupButtons) {
    const active = button.dataset.holdingGroup === group;
    button.classList.toggle('selected', active);
    button.setAttribute('aria-pressed', String(active));
  }
  sessionStorage.setItem('rs3-holdings-group', group);
}
showHoldingGroup(sessionStorage.getItem('rs3-holdings-group') === 'owned' ? 'owned' : 'invested');
holdingGroupButtons.forEach(button => button.onclick = () => { showHoldingGroup(button.dataset.holdingGroup); searchItems('holdings'); });
const tradeGroupButtons = document.querySelectorAll('[data-trade-group]');
function showTradeGroup(group) {
  $('flipTrades').hidden = group !== 'flip';
  $('holdingTrades').hidden = group !== 'holding';
  for (const button of tradeGroupButtons) {
    const active = button.dataset.tradeGroup === group;
    button.classList.toggle('selected', active);
    button.setAttribute('aria-pressed', String(active));
  }
}
showTradeGroup(sessionStorage.getItem('rs3-trade-group') === 'holding' ? 'holding' : 'flip');
tradeGroupButtons.forEach(button => button.onclick = () => {
  showTradeGroup(button.dataset.tradeGroup);
  sessionStorage.setItem('rs3-trade-group', button.dataset.tradeGroup);
});
const isTradingPage = page => page === 'flipping' || page === 'trades';
function showPage(page) {
  const trading = isTradingPage(page);
  $('trading').hidden = !trading;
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
const savedPage = previousPage === 'alerts' ? 'settings' : previousPage;
showPage(pages.some(section => section.id === savedPage) ? savedPage : 'dashboard');
tabs.forEach(tab => tab.onclick = () => {
  const page = tab.dataset.page === 'trading' ? 'trades' : tab.dataset.page;
  showPage(page);
  sessionStorage.setItem('rs3-current-page', page);
  if (page === 'holdings') renderEditor();
  window.scrollTo(0, 0);
});
let pullStart = null, pullDistance = 0;
const pullRefresh = $('pullRefresh');
function settlePull() { document.documentElement.classList.remove('pulling'); document.documentElement.style.removeProperty('--pull-offset'); }
function cancelPull() { pullStart = null; pullDistance = 0; pullRefresh.hidden = true; settlePull(); }
document.addEventListener('touchstart', event => {
  if (event.touches.length !== 1) { cancelPull(); return; }
  if (busy || scrollY > 0 || !matchMedia('(pointer:coarse)').matches || event.target.closest('.holding,input,textarea,select,[contenteditable="true"]')) return;
  pullStart = { x: event.touches[0].clientX, y: event.touches[0].clientY }; pullDistance = 0;
}, { passive: true });
document.addEventListener('touchmove', event => {
  if (!pullStart) return;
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
  sales = readSales(sales);
  const restored = readPortfolio(holdings, balances, legacyInvestmentGP, game.id);
  holdings = restored.holdings; balances = restored.balances; legacyInvestmentGP = restored.legacyInvestmentGP;
  if (!Number.isSafeInteger(total())) market = null;
  savePortfolioData(); openPortfolio();
}
setInterval(() => { if (!$('app').hidden) refresh() }, 300000);
