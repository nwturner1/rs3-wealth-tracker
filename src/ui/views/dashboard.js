import {
  buildChartEntries,
  isInvested,
  portfolioValues,
  tradingCapital,
} from '../../domain/portfolio.js';

export function createDashboardView({
  $,
  game,
  gp,
  total,
  unpricedPositions,
  getState,
  renderHoldingQuoteStatus,
  renderHistory,
}) {
  let selected = -1,
    lastX = null,
    lastY = null,
    chartEntries = [];
  const pct = (value, total) => (total ? (100 * value) / total : 0);

  function highlight(i) {
    const entry = chartEntries[i],
      t = total();
    document
      .querySelectorAll('#pie .slice')
      .forEach((slice) =>
        slice.classList.toggle(
          'muted',
          !!entry && Number(slice.dataset.i) !== i,
        ),
      );
    document
      .querySelectorAll('#legend .row')
      .forEach((row) =>
        row.classList.toggle('active', Number(row.dataset.i) === i),
      );
    $('centerValue').textContent = entry
      ? pct(entry.value, t).toFixed(1) + '%'
      : gp(t);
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
    el.dataset.i = i;
    el.setAttribute('tabindex', '0');
    el.setAttribute('role', 'button');
    el.addEventListener('pointermove', (e) => {
      if (
        e.pointerType === 'mouse' &&
        (e.movementX ||
          e.movementY ||
          (lastX !== null && (lastX !== e.clientX || lastY !== e.clientY)))
      )
        highlight(i);
      lastX = e.clientX;
      lastY = e.clientY;
    });
    el.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'mouse') highlight(selected);
    });
    el.addEventListener('click', () => toggleSelection(i));
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleSelection(i);
      }
      if (e.key === 'Escape') clearSelection();
    });
    el.addEventListener('blur', () => {
      if (selected < 0) highlight(-1);
    });
  }
  function render() {
    const { holdings, flips, market, chartHoldingLimit } = getState();
    const values = portfolioValues(
        holdings,
        tradingCapital(flips, market, undefined, game.id),
        game.id,
      ),
      t = values.total;
    $('totalWealth').textContent =
      (unpricedPositions() ? '≥ ' : '') + gp(t) + ' GP';
    const svg = $('pie'),
      legend = $('legend'),
      ns = 'http://www.w3.org/2000/svg';
    chartEntries = buildChartEntries(
      holdings,
      values,
      chartHoldingLimit,
      game.id,
    );
    svg.replaceChildren();
    legend.replaceChildren();
    let angle = -Math.PI / 2;
    const point = (r, x) =>
      [170 + r * Math.cos(x), 170 + r * Math.sin(x)].join(' ');
    chartEntries.forEach(({ label, value, color, details, group }, i) => {
      const sweep = (value / t) * Math.PI * 2,
        gap = Math.min(0.009, sweep / 4),
        start = angle + gap,
        end = angle + sweep - gap;
      const largeArc = end - start > Math.PI ? 1 : 0,
        percent = pct(value, t).toFixed(1) + '%';
      const slice = document.createElementNS(ns, 'path');
      slice.setAttribute(
        'd',
        [
          'M',
          point(150, start),
          'A 150 150 0',
          largeArc,
          '1',
          point(150, end),
          'L',
          point(87, end),
          'A 87 87 0',
          largeArc,
          '0',
          point(87, start),
          'Z',
        ].join(' '),
      );
      slice.setAttribute('fill', color);
      slice.setAttribute('class', 'slice');
      slice.setAttribute(
        'aria-label',
        [label, gp(value), 'GP', percent].join(' '),
      );
      interact(slice, i);
      svg.append(slice);
      angle += sweep;

      const row = document.createElement('div');
      row.className = 'row';
      row.innerHTML =
        '<span class="dot"></span><span class="legend-label"></span><span class="amount"></span><span class="pct"></span>';
      const [dot, name, amount, share] = row.children;
      dot.style.background = color;
      name.textContent = label;
      amount.textContent = gp(value);
      share.textContent = percent;
      if (group === 'owned') {
        const index = holdings.findIndex(
          (item) =>
            !isInvested(item) &&
            item.name === label &&
            item.unit * item.quantity === value,
        );
        if (index >= 0) row.dataset.quoteHoldingIndex = index;
      }
      if (details?.length) {
        const summary = document.createElement('span');
        summary.className = 'legend-details muted';
        for (const item of details) {
          const line = document.createElement('span'),
            itemName = document.createElement('span'),
            itemAmount = document.createElement('span');
          itemName.textContent = item.label;
          itemAmount.textContent = gp(item.value);
          const index = holdings.findIndex(
            (holding) =>
              isInvested(holding) === (label === 'Investments') &&
              holding.name === item.label &&
              holding.unit * holding.quantity === item.value,
          );
          if (index >= 0) line.dataset.quoteHoldingIndex = index;
          line.append(itemName, itemAmount);
          summary.append(line);
        }
        row.append(summary);
      }
      interact(row, i);
      legend.append(row);
    });
    clearSelection();
    renderHoldingQuoteStatus();
    $('tradingCapital').textContent = gp(values.trading) + ' GP';
    const stats = [
      ['Owned items', values.owned],
      ['Cash & trading', values.cash + values.trading],
      ['Investments', values.investments],
    ];
    $('metrics').innerHTML = stats
      .map(
        ([name, value]) =>
          '<div class="metric"><small>' +
          name +
          '</small><strong>' +
          gp(value) +
          '</strong><small>' +
          pct(value, t).toFixed(1) +
          '% of wealth</small></div>',
      )
      .join('');
    renderHistory();
  }
  $('pie').addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse') highlight(selected);
  });
  $('pie').addEventListener('pointermove', (e) => {
    if (!e.target.classList.contains('slice') && e.pointerType === 'mouse')
      highlight(selected);
  });
  $('pie').addEventListener('click', (e) => {
    if (!e.target.classList.contains('slice')) clearSelection();
  });
  return { render, highlight, clearSelection };
}
