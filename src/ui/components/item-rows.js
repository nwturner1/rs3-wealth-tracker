import {
  isInvested,
  isLivePricedItem,
  recentTrades,
} from '../../domain/portfolio.js';

export function closeMenuBeforeAction(
  menu,
  trigger,
  run,
  schedule = (callback) =>
    globalThis.requestAnimationFrame
      ? globalThis.requestAnimationFrame(callback)
      : callback(),
) {
  menu.open = false;
  trigger.focus();
  schedule(run);
}

export function setDisclosureCaret(button, open, document) {
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.setAttribute('class', 'item-activity-caret');
  icon.setAttribute('viewBox', '0 0 12 12');
  icon.setAttribute('aria-hidden', 'true');
  icon.setAttribute('focusable', 'false');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', open ? 'M2 8 6 4 10 8' : 'M2 4 6 8 10 4');
  icon.append(path);
  button.replaceChildren(icon);
  button.setAttribute('aria-expanded', String(open));
}

export function createItemRows({
  game,
  gp,
  itemLabel,
  editPosition,
  saleDialog,
  moveHolding,
  removeFlip,
  removeItem,
  positionFocus,
  flipValuation,
  getMarket = () => null,
  document = globalThis.document,
}) {
  const expandedActivityKeys = new Set();
  const activityState = new WeakMap();
  const tradeTimeFormat = new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

  function renderItemActivity(panel, item) {
    panel.replaceChildren();
    const seen = new Set();
    const trades = recentTrades([item.id], getMarket(), game.id).filter(
      (trade) => {
        if (seen.has(trade.side)) return true;
        seen.add(trade.side);
        return false;
      },
    );
    if (!trades.length) return;
    const list = document.createElement('ol');
    list.className = 'item-market-trades';
    for (const trade of trades) {
      const row = document.createElement('li'),
        description = document.createElement('span'),
        time = document.createElement('time'),
        price = document.createElement('strong');
      const date = new Date(trade.time * 1000);
      row.className = 'item-market-trade';
      row.dataset.tradeSide = trade.side;
      time.dateTime = date.toISOString();
      time.textContent = tradeTimeFormat.format(date);
      description.className = 'item-trade-description';
      description.append(trade.side + ' · ', time);
      price.className = 'position-value';
      price.textContent = gp(trade.unit) + ' GP';
      price.title = trade.unit.toLocaleString('en-US') + ' GP per item';
      row.append(description, price);
      list.append(row);
    }
    panel.append(list);
  }
  function toggleActivity(key) {
    if (expandedActivityKeys.has(key)) expandedActivityKeys.delete(key);
    else expandedActivityKeys.add(key);
    document
      .querySelectorAll('.position-row[data-activity-key]')
      .forEach((row) => {
        const state = activityState.get(row);
        if (state?.key === key) state.update(expandedActivityKeys.has(key));
      });
  }
  function appendItemActivity(row) {
    const panel = row._itemActivityPanel;
    if (panel && panel.parentElement !== row) row.append(panel);
  }

  function holdingBadge(item) {
    const badge = document.createElement('small');
    badge.className = 'holding-kind';
    badge.dataset.group = isInvested(item) ? 'invested' : 'owned';
    badge.textContent = isInvested(item) ? 'Invested' : 'Owned';
    return badge;
  }
  function holdingQuantity(item) {
    return (
      item.quantity.toLocaleString() +
      (item.unit === null
        ? ' · Price unavailable'
        : ' × ' + gp(item.unit) + ' GP')
    );
  }
  function emptyMessage(text) {
    const p = document.createElement('p');
    p.className = 'muted empty-state';
    p.textContent = text;
    return p;
  }
  function updatePositionSummary(row, item) {
    row
      .querySelector('.position-summary')
      .replaceChildren(holdingQuantity(item), ' ', holdingBadge(item));
    row.querySelector('.position-value').textContent =
      item.unit === null
        ? 'Unavailable'
        : gp(item.quantity * item.unit) + ' GP';
  }
  function itemRow(item, quantity, value, actions = null) {
    const row = document.createElement('span'),
      identity = document.createElement('span'),
      summary = document.createElement('span'),
      amount = document.createElement('span');
    row.className = 'item-row';
    identity.className = 'position-identity';
    summary.className = 'position-summary muted';
    amount.className = 'position-amount';
    summary.append(quantity);
    identity.append(itemLabel(item), summary);
    if (typeof value === 'string') {
      const total = document.createElement('strong');
      total.className = 'position-value';
      total.textContent = value;
      amount.append(total);
    } else amount.append(value);
    row.append(identity, amount, actions ?? document.createElement('span'));
    return row;
  }
  function overflowMenu(name, entries) {
    const menu = document.createElement('div'),
      trigger = document.createElement('button'),
      list = document.createElement('span');
    menu.className = 'item-actions';
    trigger.className = 'overflow-trigger edit-position';
    trigger.type = 'button';
    trigger.textContent = '⋯';
    trigger.setAttribute('aria-label', 'Actions for ' + name);
    trigger.setAttribute('aria-haspopup', 'menu');
    list.className = 'overflow-options';
    trigger.setAttribute('aria-expanded', 'false');
    const dynamicLabels = [];
    Object.defineProperty(menu, 'open', {
      configurable: true,
      get: () =>
        typeof menu.hasAttribute === 'function'
          ? menu.hasAttribute('open')
          : Boolean(menu._open),
      set: (open) => setMenuOpen(Boolean(open)),
    });
    const setMenuOpen = (open) => {
      menu._open = open;
      if (typeof menu.setAttribute === 'function') {
        if (open) menu.setAttribute('open', '');
        else if (typeof menu.removeAttribute === 'function')
          menu.removeAttribute('open');
      }
      trigger.setAttribute('aria-expanded', String(open));
      if (!open) return;

      document.querySelectorAll('.item-actions[open]').forEach((other) => {
        if (other !== menu) other.open = false;
      });
      menu.classList.remove('opens-up');
      list.style.maxHeight = '';
      const viewport = window.visualViewport,
        navigation = document.querySelector('.app-nav');
      const navTop =
        navigation && getComputedStyle(navigation).position === 'fixed'
          ? navigation.getBoundingClientRect().top
          : innerHeight;
      const bottom =
        Math.min(
          navTop,
          viewport ? viewport.offsetTop + viewport.height : innerHeight,
        ) - 8;
      const bounds = list.getBoundingClientRect(),
        anchor = trigger.getBoundingClientRect();
      const top = (viewport?.offsetTop ?? 0) + 8;
      const above = Math.max(0, anchor.top - top - 4),
        below = Math.max(0, bottom - anchor.bottom - 4);
      const opensUp = bounds.height > below && above > below;
      menu.classList.toggle('opens-up', opensUp);
      list.style.maxHeight = Math.floor(opensUp ? above : below) + 'px';
      dynamicLabels.forEach((updateLabel) => updateLabel());
    };
    for (const entry of entries) {
      const button = document.createElement('button');
      button.type = 'button';
      const updateLabel = () => {
        button.textContent =
          typeof entry.label === 'function' ? entry.label() : entry.label;
      };
      updateLabel();
      if (typeof entry.label === 'function') dynamicLabels.push(updateLabel);
      if (entry.ariaLabel) button.setAttribute('aria-label', entry.ariaLabel);
      if (entry.danger) button.className = 'danger';
      button.onclick = () => closeMenuBeforeAction(menu, trigger, entry.run);
      list.append(button);
    }
    menu.append(trigger, list);
    trigger.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      setMenuOpen(!menu.open);
    });
    menu.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        menu.open = false;
        trigger.focus();
      }
    });
    return menu;
  }
  function positionRow(item, index, type) {
    const row = document.createElement('div');
    row.className =
      'holding position-row' + (type === 'flip' ? ' flip-row' : '');
    row.dataset.positionIndex = index;
    const expandable = isLivePricedItem(item.id, game.id);
    const group =
      type === 'holding' ? (isInvested(item) ? 'invested' : 'owned') : 'flip';
    const activityKey = `${type}:${group}:${item.id}`;
    const panel = expandable ? document.createElement('section') : null;
    if (panel) {
      row.dataset.activityKey = activityKey;
      panel.className = 'item-market-activity';
      panel.id = `item-market-activity-${type}-${group}-${item.id}-${index}`;
      panel.setAttribute('role', 'region');
      panel.setAttribute('aria-label', 'Recent trades for ' + item.name);
      panel.hidden = true;
    }
    const activityToggle = expandable ? document.createElement('button') : null;
    if (activityToggle) {
      activityToggle.type = 'button';
      activityToggle.className = 'item-activity-toggle';
    }
    if (activityToggle) activityToggle.setAttribute('aria-controls', panel.id);
    const updateActivity = (open) => {
      setDisclosureCaret(activityToggle, open, document);
      activityToggle.setAttribute(
        'aria-label',
        (open ? 'Hide' : 'Show') + ' recent trades for ' + item.name,
      );
      panel.hidden = !open;
      row.classList.toggle('activity-expanded', open);
      if (open) renderItemActivity(panel, item);
    };
    if (expandable)
      activityState.set(row, { key: activityKey, update: updateActivity });
    if (activityToggle)
      activityToggle.onclick = (event) => {
        event.stopPropagation();
        toggleActivity(activityKey);
      };
    const rowControls = document.createElement('span');
    rowControls.className = 'position-row-controls';
    const entries = [
      {
        label: 'Edit',
        ariaLabel: 'Edit ' + item.name,
        run: () => editPosition(type, index),
      },
    ];
    if (type === 'holding') {
      if (item.id !== 995)
        entries.push({
          label: 'Record sale',
          ariaLabel: 'Record sale of ' + item.name,
          run: () => saleDialog(index),
        });
      if (item.id !== 995)
        entries.push({
          label: 'Move to ' + (isInvested(item) ? 'Owned' : 'Invested'),
          run: () => {
            moveHolding(index);
            positionFocus(type, index, item)()?.focus();
          },
        });
    }
    if (item.id !== 995)
      entries.push({
        label: 'Remove',
        ariaLabel: 'Remove ' + item.name,
        danger: true,
        run: () => {
          if (type === 'flip') removeFlip(index);
          else removeItem(index);
          positionFocus(type, index, item)()?.focus();
        },
      });
    const quantity =
      type === 'flip'
        ? item.quantity.toLocaleString() + ' items'
        : holdingQuantity(item);
    const unit = type === 'flip' ? flipValuation(item).unit : item.unit;
    const value =
      unit === null ? 'Unavailable' : gp(unit * item.quantity) + ' GP';
    if (activityToggle) rowControls.append(activityToggle);
    rowControls.append(overflowMenu(item.name, entries));
    row.append(itemRow(item, quantity, value, rowControls));
    if (type === 'holding')
      row.querySelector('.position-summary').append(' ', holdingBadge(item));
    row._itemActivityPanel = panel;
    if (expandable) {
      row.addEventListener('click', (event) => {
        if (
          event.defaultPrevented ||
          event.target.closest(
            'a,button,summary,input,select,textarea,.item-actions,[contenteditable="true"]',
          )
        )
          return;
        toggleActivity(activityKey);
      });
      updateActivity(expandedActivityKeys.has(activityKey));
    }
    return row;
  }
  return {
    holdingBadge,
    holdingQuantity,
    emptyMessage,
    updatePositionSummary,
    itemRow,
    overflowMenu,
    positionRow,
    appendItemActivity,
  };
}
