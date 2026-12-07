import {
  createReturnDetails,
  updateReturnDetails,
} from '../components/position-returns.js';
import {
  MAX_QUOTE_AGE,
  cachedTrades,
  marketQuoteCounts,
  recentTrades,
  saleAmounts,
} from '../../domain/portfolio.js';

export function createTradingView({
  $,
  gp,
  getState,
  unpricedPositions,
  actions,
  positionRow,
  appendItemActivity,
  setupItemReorder,
  emptyMessage,
  flipValuation,
  valuationIssue,
  itemRow,
}) {
  const tradeTimeFormat = new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

  function renderMarketSummary() {
    const { holdings, flips, market, failedRefreshAt, game } = getState();
    const { quoted, tracked } = marketQuoteCounts(
      holdings,
      flips,
      market,
      undefined,
      game.id,
    );
    const failed = failedRefreshAt !== null,
      checked = new Date(market?.at);
    const missing = unpricedPositions();
    const summary = `${quoted} of ${tracked} quotes ${failed ? 'saved' : 'fresh'}${missing ? ` · ${missing} unpriced position${missing === 1 ? '' : 's'} excluded from total` : ''}`;
    const line = $('lastMarketCheck');
    if (Number.isFinite(checked.getTime())) {
      const time = document.createElement('time');
      time.dateTime = checked.toISOString();
      time.textContent = checked.toLocaleTimeString(undefined, {
        hour: 'numeric',
        minute: '2-digit',
      });
      time.title = checked.toLocaleString();
      line.replaceChildren(summary + ' · Updated ', time);
    } else line.textContent = summary + ' · Not updated yet';
    line.hidden = false;
  }
  function quoteDetails(item) {
    const list = document.createElement('dl');
    list.className = 'quote-details';
    for (const side of ['Instant buy', 'Instant sell']) {
      const cell = document.createElement('div'),
        label = document.createElement('dt'),
        value = document.createElement('dd');
      label.textContent = side;
      const amount = document.createElement('span');
      amount.dataset.tradeSide = side;
      const time = document.createElement('time');
      time.className = 'quote-time';
      value.append(amount, time);
      cell.append(label, value);
      list.append(cell);
    }
    updateQuoteDetails(list, item);
    return list;
  }
  function updateQuoteDetails(row, item) {
    const { market, game } = getState();
    const trades = cachedTrades(item.id, market, game.id);
    for (const price of row.querySelectorAll('[data-trade-side]')) {
      const trade = trades.find(
        (trade) => trade.side === price.dataset.tradeSide,
      );
      price.textContent = trade
        ? trade.unit.toLocaleString('en-US') +
          ' GP' +
          (trade.time < Date.now() / 1000 - MAX_QUOTE_AGE ? ' · stale' : '')
        : 'Unavailable';
      const time = price.parentElement.querySelector('time');
      time.textContent = trade
        ? tradeTimeFormat.format(new Date(trade.time * 1000))
        : '';
      if (trade) time.dateTime = new Date(trade.time * 1000).toISOString();
      else time.removeAttribute('datetime');
      price.title = trade
        ? trade.unit.toLocaleString('en-US') +
          ' GP · ' +
          tradeTimeFormat.format(new Date(trade.time * 1000))
        : '';
    }
  }
  function updateNetReturns(row, trades, item) {
    const buy = trades.find((trade) => trade.side === 'Instant buy')?.unit;
    const sell = trades.find((trade) => trade.side === 'Instant sell')?.unit;
    const margin =
      buy != null && sell > 0
        ? saleAmounts({
            game: getState().game.id,
            id: item.id,
            price: buy,
            quantity: 1,
          }).net - sell
        : null;
    updateReturnDetails(
      row.querySelector('.net-returns'),
      margin,
      margin === null ? null : (margin / sell) * 100,
      gp,
    );
  }

  function renderFlips() {
    const { flips } = getState();
    const box = $('flipEditor');
    box.replaceChildren();
    $('undoFlipRemove').hidden = !actions.removedFlip;
    if (!flips.length)
      box.append(emptyMessage('No active flips. Add a flip to get started.'));
    flips.forEach((flip, index) => {
      const row = positionRow(flip, index, 'flip');
      row.append(quoteDetails(flip));
      const returns = createReturnDetails(
        ['Net margin / item', 'Net ROI'],
        'After GE tax; based on latest instant buy and instant sell prices',
      );
      row.append(returns);
      const note = document.createElement('small');
      note.className = 'holding-price-note';
      row.append(note);
      appendItemActivity(row);
      box.append(row);
      setupItemReorder(row, index, 'flip', flip.name);
    });
    updateFlipPrices();
  }
  function updateFlipPrices() {
    const { flips } = getState();
    const rows = $('flipEditor').children;
    flips.forEach((flip, index) => {
      const valuation = flipValuation(flip),
        note = rows[index].querySelector('.holding-price-note');
      rows[index].querySelector('.position-value').textContent =
        valuation.unit === null
          ? 'Unavailable'
          : gp(valuation.unit * flip.quantity) + ' GP';
      note.textContent = valuationIssue(valuation);
      note.classList.toggle('has-issue', !!note.textContent);
      updateQuoteDetails(rows[index], flip);
      const { market, game } = getState();
      updateNetReturns(
        rows[index],
        cachedTrades(flip.id, market, game.id),
        flip,
      );
    });
  }
  function renderTrades() {
    const { holdings, flips, market, game } = getState();
    const box = $('recentTradeRows');
    box.replaceChildren();
    const names = new Map(
      [...holdings, ...flips].map((item) => [item.id, item]),
    );
    const reports = recentTrades(names.keys(), market, game.id);
    $('recentTradeStatus').hidden = reports.length > 0;
    $('recentTradeStatus').textContent = names.size
      ? 'No saved market activity is available.'
      : 'Add holdings or flips to see recent quotes.';
    box.hidden = !reports.length;
    for (const report of reports) {
      const row = document.createElement('li'),
        date = new Date(report.time * 1000),
        description = document.createElement('span'),
        time = document.createElement('time');
      row.className = 'trade-report';
      time.dateTime = date.toISOString();
      time.textContent = tradeTimeFormat.format(date);
      description.append(report.side + ' · ', time);
      const quote = document.createElement('span'),
        price = document.createElement('strong'),
        unit = document.createElement('small');
      price.className = 'position-value';
      price.textContent = gp(report.unit) + ' GP';
      price.title = report.unit.toLocaleString('en-US') + ' GP per item';
      unit.className = 'muted';
      unit.textContent = 'per item';
      quote.className = 'quote-amount';
      quote.append(price, unit);
      row.append(itemRow(names.get(report.id), description, quote));
      box.append(row);
    }
  }
  return {
    renderMarketSummary,
    quoteDetails,
    updateQuoteDetails,
    renderFlips,
    updateFlipPrices,
    renderTrades,
  };
}
