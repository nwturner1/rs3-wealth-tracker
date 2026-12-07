import { isInvested } from '../../domain/portfolio.js';

export function closeMenuBeforeAction(menu, trigger, run, schedule = callback => globalThis.requestAnimationFrame ? globalThis.requestAnimationFrame(callback) : callback()) {
  menu.open = false;
  trigger.focus();
  schedule(run);
}

export function createItemRows({ game, gp, itemLabel, editPosition, saleDialog, moveHolding, removeFlip, removeItem, positionFocus, flipValuation, document = globalThis.document }) {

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
      button.onclick = () => closeMenuBeforeAction(menu, trigger, entry.run);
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
      if (item.id !== 995) entries.push({ label: 'Move to ' + (isInvested(item) ? 'Owned' : 'Invested'), run: () => { moveHolding(index); positionFocus(type, index, item)()?.focus(); } });
    }
    if (item.id !== 995) entries.push({ label: 'Remove', ariaLabel: 'Remove ' + item.name, danger: true, run: () => {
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
  return { holdingBadge, holdingQuantity, emptyMessage, updatePositionSummary, itemRow, overflowMenu, positionRow };
}
