import {
  isInvested,
  saleValues,
  salesSummary,
} from '../../domain/portfolio.js';
import { setDisclosureCaret } from '../components/item-rows.js';

export function createHistoryView({
  $,
  gp,
  getState,
  persistPortfolio,
  queueBackup,
  status,
  itemLabel,
  itemRow,
  overflowMenu,
  total,
  unpricedPositions,
  document = globalThis.document,
  confirm = globalThis.confirm,
}) {
  function renderSales() {
    const { sales, market } = getState();
    const rows = $('salesRows'),
      summary = $('salesSummary');
    const from = $('salesFrom').value,
      to = $('salesTo').value,
      invalidRange = from && to && from > to;
    const fieldText = (value) =>
      value
        ? value.slice(5, 7) + '/' + value.slice(8, 10) + '/' + value.slice(0, 4)
        : 'mm/dd/yyyy';
    $('salesFromText').textContent = fieldText(from);
    $('salesToText').textContent = fieldText(to);
    const dateLabel = (value) =>
      new Date(value + 'T12:00:00').toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
    $('salesDateLabel').textContent = invalidRange
      ? 'Check dates'
      : from && to
        ? from === to
          ? dateLabel(from)
          : `${dateLabel(from)} \u2013 ${dateLabel(to)}`
        : from
          ? 'From ' + dateLabel(from)
          : to
            ? 'Through ' + dateLabel(to)
            : 'All time';
    if (from || to) {
      $('salesRange').value = 'custom';
      $('salesDateFilter').hidden = false;
    }
    const rangeStatus = $('salesRangeStatus');
    rangeStatus.hidden = !invalidRange;
    rangeStatus.textContent = invalidRange
      ? 'Choose an end date on or after the start date.'
      : '';
    const visible = invalidRange
      ? []
      : sales.filter((sale) => {
          const date = new Date(sale.date);
          const day = [
            date.getFullYear(),
            String(date.getMonth() + 1).padStart(2, '0'),
            String(date.getDate()).padStart(2, '0'),
          ].join('-');
          return (!from || day >= from) && (!to || day <= to);
        });
    rows.replaceChildren();
    summary.replaceChildren();
    rows.hidden = summary.hidden = visible.length === 0;
    $('salesEmpty').hidden = !!invalidRange || visible.length > 0;
    $('salesEmpty').textContent = sales.length
      ? 'No sales in this date range.'
      : 'No sales yet. Use a holding’s actions to record a sale.';
    const money = (value) => (value === null ? 'Unknown' : gp(value) + ' GP');
    const profit = (value) => (value > 0 ? '+' + money(value) : money(value));
    const roi = (value, unknown = false) =>
      value === null ? (unknown ? 'Unknown' : 'N/A') : value.toFixed(1) + '%';
    function details(parent, entries, className = 'sales-values') {
      const list = document.createElement('dl');
      list.className = className;
      for (const [label, value, result] of entries) {
        const cell = document.createElement('div'),
          dt = document.createElement('dt'),
          dd = document.createElement('dd');
        dt.className = 'muted';
        dt.textContent = label;
        dd.textContent = value;
        if (result != null)
          dd.dataset.result =
            result > 0 ? 'gain' : result < 0 ? 'loss' : 'neutral';
        cell.append(dt, dd);
        list.append(cell);
      }
      parent.append(list);
    }
    const totals = salesSummary(visible);
    details(
      summary,
      [
        ['Realized profit / loss', profit(totals.profit), totals.profit],
        ['Overall ROI', roi(totals.roi, totals.profit === null), totals.roi],
        ['Total received', money(totals.proceeds)],
        ['Sales', visible.length.toLocaleString()],
      ],
      'sales-totals',
    );
    for (const sale of visible.sort(
      (a, b) => Date.parse(b.date) - Date.parse(a.date),
    )) {
      const row = document.createElement('li'),
        disclosure = document.createElement('section'),
        identity = document.createElement('span'),
        time = document.createElement('time'),
        note = document.createElement('span');
      row.className = 'sales-row';
      disclosure.className = 'sale-details';
      disclosure.id = 'sale-details-' + rows.childElementCount;
      disclosure.hidden = true;
      disclosure.setAttribute('role', 'region');
      disclosure.setAttribute('aria-label', 'Sale details for ' + sale.name);
      time.dateTime = sale.date;
      time.textContent = new Date(sale.date).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
      time.title = new Date(sale.date).toLocaleString();
      note.className = 'muted';
      note.textContent =
        `${sale.quantity.toLocaleString()} \u00d7 ${gp(sale.price)} GP/item \u00b7 ${isInvested(sale) ? 'Invested' : 'Owned'}` +
        (sale.channel
          ? ' · ' +
            (sale.channel === 'direct' ? 'Direct trade' : 'Grand Exchange')
          : '');
      const deleteSale = () => {
        if (
          !confirm(
            `Delete this sale of ${sale.name} from sales history? This cannot be undone. Holdings and Coins will stay unchanged.`,
          )
        )
          return;
        try {
          const remaining = sales.filter(
            (entry) => entry.saleId !== sale.saleId,
          );
          persistPortfolio({ sales: remaining }, market, false);
          queueBackup();
          renderSales();
          status('Sale deleted from history');
        } catch (error) {
          status('Could not delete sale: ' + error.message);
        }
      };
      const values = saleValues(sale);
      const result = document.createElement('span'),
        proceeds = document.createElement('strong'),
        outcome = document.createElement('small');
      result.className = 'sales-result';
      proceeds.textContent = money(values.proceeds);
      outcome.textContent =
        profit(values.profit) + (values.profit === null ? ' profit' : ' P/L');
      if (values.profit !== null)
        outcome.dataset.result =
          values.profit > 0 ? 'gain' : values.profit < 0 ? 'loss' : 'neutral';
      proceeds.className = 'position-value';
      identity.append(sale.quantity.toLocaleString() + ' sold · ', time);
      result.append(proceeds, outcome);
      const detailsToggle = document.createElement('button'),
        controls = document.createElement('span');
      detailsToggle.type = 'button';
      detailsToggle.className = 'sale-details-toggle item-activity-toggle';
      detailsToggle.setAttribute('aria-controls', disclosure.id);
      const setDetailsOpen = (open) => {
        disclosure.hidden = !open;
        setDisclosureCaret(detailsToggle, open, document);
        detailsToggle.setAttribute(
          'aria-label',
          (open ? 'Hide' : 'Show') + ' sale details for ' + sale.name,
        );
      };
      setDetailsOpen(false);
      detailsToggle.onclick = (event) => {
        event.stopPropagation();
        setDetailsOpen(disclosure.hidden);
      };
      controls.className = 'sales-controls';
      controls.append(detailsToggle);
      const saleItem = itemRow(sale, identity, result, controls);
      disclosure.append(note);
      const proceedsDetails = Object.hasOwn(sale, 'tax')
        ? [
            ['Gross proceeds', money(sale.price * sale.quantity)],
            ['GE tax', money(sale.tax)],
            ['Net proceeds', money(values.proceeds)],
          ]
        : [['Sale total', money(values.proceeds)]];
      details(disclosure, [
        ...proceedsDetails,
        ['Total cost', money(values.cost)],
        ['Profit / loss', profit(values.profit), values.profit],
        ['ROI', roi(values.roi, values.cost === null), values.roi],
      ]);
      const actions = overflowMenu(sale.name, [
        {
          label: 'Delete sale',
          ariaLabel: 'Delete sale of ' + sale.name + ' on ' + time.textContent,
          danger: true,
          run: deleteSale,
        },
      ]);
      controls.append(actions);
      row.append(saleItem, disclosure);
      row.addEventListener('click', (event) => {
        if (
          event.defaultPrevented ||
          event.target.closest(
            'a,button,summary,input,select,textarea,.item-actions,[contenteditable="true"]',
          )
        )
          return;
        setDetailsOpen(disclosure.hidden);
      });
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
    try {
      input.showPicker?.();
    } catch {
      /* Leave focus unchanged so an unavailable picker does not select a date segment. */
    }
  }
  $('salesFrom').onclick = $('salesTo').onclick = (event) =>
    openSalesDatePicker(event.currentTarget);
  $('clearSalesFilter').onclick = () => {
    $('salesFrom').value = $('salesTo').value = '';
    $('salesRange').value = 'all';
    $('salesDateFilter').hidden = true;
    renderSales();
  };
  $('salesRange').onchange = () => {
    if ($('salesRange').value === 'all') $('clearSalesFilter').onclick();
    else {
      $('salesDateFilter').hidden = false;
      openSalesDatePicker($('salesFrom'));
    }
  };
  function renderHistory() {
    const { history } = getState();
    renderSales();
    const svg = $('historyChart'),
      rows = $('historyRows'),
      ns = 'http://www.w3.org/2000/svg';
    svg.replaceChildren();
    rows.replaceChildren();
    const summary = $('historySummary'),
      empty = $('historyEmpty');
    $('historyTotal').textContent =
      (unpricedPositions() ? '≥ ' : '') + gp(total()) + ' GP';
    summary.removeAttribute('data-result');
    if (history.length < 2) {
      summary.textContent = history.length
        ? 'First snapshot · ' + history[0].date
        : 'No snapshots yet';
      empty.textContent =
        'More snapshots are needed to show your wealth trend. Open the tracker on another day to build your history.';
      empty.hidden = false;
      svg.setAttribute('hidden', '');
      rows.parentElement.hidden = true;
      return;
    }
    empty.hidden = true;
    svg.removeAttribute('hidden');
    rows.parentElement.hidden = false;
    const first = history[0],
      last = history.at(-1),
      change = last.value - first.value;
    const percent = first.value
      ? ' (' +
        (change > 0 ? '+' : '') +
        ((change / first.value) * 100).toFixed(1) +
        '%)'
      : '';
    summary.textContent =
      (change > 0 ? '+' : '') +
      gp(change) +
      ' GP' +
      percent +
      ' since ' +
      first.date;
    summary.dataset.result =
      change > 0 ? 'gain' : change < 0 ? 'loss' : 'neutral';
    if (unpricedPositions()) {
      summary.textContent =
        'Valuation incomplete · trend shows complete recorded snapshots';
      summary.dataset.result = 'neutral';
    }
    const values = history.map((entry) => entry.value),
      min = Math.min(...values),
      max = Math.max(...values);
    const span = max - min || Math.max(max * 0.01, 1);
    const points = values.map((value, index) => [
      history.length === 1 ? 340 : 76 + (index / (history.length - 1)) * 540,
      196 - ((value - min) / span) * 164,
    ]);
    function shape(tag, attrs, text) {
      const node = document.createElementNS(ns, tag);
      for (const [key, value] of Object.entries(attrs))
        node.setAttribute(key, value);
      if (text != null) node.textContent = text;
      svg.append(node);
      return node;
    }
    shape('title', {}, 'Daily wealth from ' + first.date + ' to ' + last.date);
    shape(
      'desc',
      {},
      summary.textContent +
        '. Range: ' +
        gp(min) +
        ' to ' +
        gp(max) +
        ' GP. Exact recent values are listed under Recent snapshots.',
    );
    for (const [y, value] of [
      [32, max],
      [114, min + (max - min) / 2],
      [196, min],
    ]) {
      shape('line', { x1: 76, x2: 616, y1: y, y2: y, class: 'chart-grid' });
      shape('text', { x: 64, y: y + 4, 'text-anchor': 'end' }, gp(value));
    }
    if (history.length > 1) {
      shape('polygon', {
        points: [[76, 196], ...points, [616, 196]]
          .map((point) => point.join(','))
          .join(' '),
        fill: 'currentColor',
        opacity: '.08',
      });
      shape('polyline', {
        points: points.map((point) => point.join(',')).join(' '),
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': 3,
        'stroke-linejoin': 'round',
        'vector-effect': 'non-scaling-stroke',
      });
    }
    shape('circle', {
      cx: points.at(-1)[0],
      cy: points.at(-1)[1],
      r: 4,
      fill: 'currentColor',
    });
    shape('text', { x: 76, y: 228 }, first.date);
    if (history.length > 1)
      shape('text', { x: 616, y: 228, 'text-anchor': 'end' }, last.date);
    history
      .slice(-10)
      .reverse()
      .forEach((entry) => {
        const row = document.createElement('div'),
          date = document.createElement('span'),
          value = document.createElement('strong');
        row.className = 'hist';
        date.textContent = entry.date;
        value.textContent = entry.value.toLocaleString('en-US') + ' GP';
        row.append(date, value);
        rows.append(row);
      });
  }
  return { renderSales, renderHistory, openSalesDatePicker };
}
