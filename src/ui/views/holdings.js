import {
  createReturnDetails,
  updateReturnDetails,
} from '../components/position-returns.js';
import {
  cachedTrades,
  fixedItemPrice,
  isInvested,
  isLivePricedItem,
  marketValuation,
  saleAmounts,
} from '../../domain/portfolio.js';

export function createHoldingsView({
  $,
  gp,
  getState,
  quoteDetails,
  updateQuoteDetails,
  updatePositionSummary,
  positionRow,
  appendItemActivity,
  setupItemReorder,
  emptyMessage,
}) {
  function valuationIssue(value) {
    if (value.unit === null) return 'Price unavailable · excluded from total';
    if (value.status === 'stale') return 'Stale price · using last known value';
    if (value.status === 'saved')
      return 'Live quote unavailable · using saved price';
    return '';
  }
  function holdingQuoteIssue(holding) {
    const { market, failedRefreshAt, game } = getState(),
      gameId = game?.id ?? 'rs3';
    if (!holding.automatic || !isLivePricedItem(holding.id, gameId)) return '';
    const valuation = marketValuation(
      cachedTrades(holding.id, market, gameId),
      Date.now() / 1000,
      { unit: holding.unit, time: holding.tradeTime, method: holding.method },
    );
    return (
      valuationIssue(valuation) ||
      (failedRefreshAt !== null ? 'Refresh failed · using saved price' : '')
    );
  }
  function editorPriceDetail(holding) {
    const fixed = fixedItemPrice(holding.id, getState().game?.id ?? 'rs3');
    if (fixed !== null) return 'Fixed price: ' + gp(fixed) + ' GP/item';
    if (!holding.automatic)
      return holding.id === 995 ? '1 GP per coin' : 'Manual price';
    if (!isLivePricedItem(holding.id, getState().game?.id ?? 'rs3'))
      return (
        (holding.unit === null
          ? 'Price unavailable'
          : 'Saved price: ' + gp(holding.unit) + ' GP') +
        ' · Wiki pricing unavailable'
      );
    const saved = holding.unit
      ? 'Saved price: ' + gp(holding.unit) + ' GP'
      : 'No saved price';
    const issue = holdingQuoteIssue(holding);
    if (issue) return saved + ' · ' + issue;
    if (holding.tradeTime)
      return (
        new Date(holding.tradeTime * 1000).toLocaleString() +
        ' · ' +
        (holding.method || 'Market quote')
      );
    return holding.unit
      ? saved + ' · waiting for a Wiki quote'
      : 'Waiting for a Wiki trade price';
  }
  function updateHoldingPerformance(row, holding) {
    const panel = row.querySelector('.holding-performance');
    if (!panel) return;
    const known = holding.cost != null;
    panel.hidden = !known;
    panel.querySelector('.net-returns').hidden = !known;
    const profit =
      holding.unit === null || !known
        ? null
        : (saleAmounts({
            game: getState().game.id,
            id: holding.id,
            price: holding.unit,
            quantity: 1,
          }).net -
            holding.cost) *
          holding.quantity;
    const totalCost = known ? holding.cost * holding.quantity : 0;
    updateReturnDetails(
      panel.querySelector('.net-returns'),
      profit,
      profit !== null && totalCost > 0 ? (profit / totalCost) * 100 : null,
      gp,
    );
    panel.querySelector('.holding-cost').textContent = known
      ? 'Cost basis: ' + gp(holding.cost) + ' GP/item'
      : '';
  }
  function renderHoldingQuoteStatus() {
    const { holdings, game } = getState();
    holdings.forEach((holding, index) => {
      const detail = $('longterm').querySelector(
        `[data-holding-index="${index}"] .holding-price-note`,
      );
      if (detail) {
        updateQuoteDetails(detail.parentElement, holding);
        updateHoldingPerformance(detail.parentElement, holding);
        detail.textContent = editorPriceDetail(holding);
        detail.classList.toggle('has-issue', !!holdingQuoteIssue(holding));
      }
    });
    for (const row of $('legend').querySelectorAll(
      '[data-quote-holding-index]',
    )) {
      const holding = holdings[Number(row.dataset.quoteHoldingIndex)];
      let note = row.querySelector(':scope > .holding-quote-note');
      if (!holdingQuoteIssue(holding)) {
        note?.remove();
        continue;
      }
      if (!note) {
        note = document.createElement('small');
        note.className = 'holding-quote-note';
        row.append(note);
      }
      note.textContent = editorPriceDetail(holding);
    }
  }
  function updateEditorPrice(index, previousUnit, holding) {
    // Refresh saved read-only values without touching any dialog draft.
    const row = $('longterm').querySelector(
      '[data-holding-index="' + index + '"]',
    );
    if (row) updatePositionSummary(row, holding);
  }
  function renderEditor() {
    const { holdings } = getState();
    const box = $('holdingsList'),
      filter = $('holdingFilter').value;
    box.replaceChildren();
    holdings.forEach((holding, index) => {
      const group = isInvested(holding) ? 'invested' : 'owned';
      if (filter !== 'all' && filter !== group) return;
      const row = positionRow(holding, index, 'holding');
      row.dataset.holdingIndex = index;
      if (
        holding.id !== 995 &&
        fixedItemPrice(holding.id, getState().game?.id ?? 'rs3') === null
      )
        row.append(quoteDetails(holding));
      if (row.dataset.activityKey) {
        const performance = document.createElement('div'),
          cost = document.createElement('small');
        performance.className = 'holding-performance';
        cost.className = 'holding-cost';
        performance.append(
          createReturnDetails(
            ['Est. net profit / loss', 'Net ROI'],
            'Estimated for the full holding at its valuation price, after GE tax',
          ),
          cost,
        );
        row.append(performance);
        updateHoldingPerformance(row, holding);
      }
      const detail = document.createElement('small');
      detail.className = 'holding-price-note muted';
      detail.textContent = editorPriceDetail(holding);
      detail.classList.toggle('has-issue', !!holdingQuoteIssue(holding));
      row.append(detail);
      appendItemActivity(row);
      box.append(row);
      setupItemReorder(
        row,
        index,
        'holding',
        holding.name + ' · ' + (isInvested(holding) ? 'Invested' : 'Owned'),
      );
    });
    if (!box.hasChildNodes())
      box.append(
        emptyMessage(
          filter === 'all'
            ? 'No holdings yet. Add an item to get started.'
            : 'No ' + filter + ' items. Add an item to get started.',
        ),
      );
  }
  return {
    valuationIssue,
    holdingQuoteIssue,
    editorPriceDetail,
    renderHoldingQuoteStatus,
    updateEditorPrice,
    renderEditor,
  };
}
