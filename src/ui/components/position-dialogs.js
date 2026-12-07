import {
  fixedItemPrice,
  isInvested,
  isLivePricedItem,
  readFlips,
  saleAmounts,
} from '../../domain/portfolio.js';
import { openDialog, closeDialog } from './dialog.js';

export function createPositionDialogs({
  $,
  game,
  gp,
  getState,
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
}) {
  function numberField(
    parent,
    text,
    value,
    { optional = false, readonly = false, min = 0, max } = {},
  ) {
    const label = document.createElement('label'),
      input = document.createElement('input');
    label.textContent = text;
    input.type = 'number';
    input.min = min;
    input.step = '1';
    input.value = value ?? '';
    input.required = !optional;
    input.readOnly = readonly;
    input.inputMode = 'numeric';
    if (max != null) input.max = max;
    label.append(input);
    parent.append(label);
    return input;
  }
  function whole(input, label, optional = false) {
    if (optional && input.value === '') return null;
    const value = input.valueAsNumber;
    if (!Number.isSafeInteger(value) || value < 0)
      throw Error('Use nonnegative whole values for ' + label);
    return value;
  }
  function positionFocus(type, index, item) {
    const box = type === 'flip' ? $('flipEditor') : $('holdingsList');
    return () =>
      box.querySelector(
        '[data-position-index="' + index + '"] .overflow-trigger',
      ) ?? $(type === 'flip' ? 'addFlip' : 'addHolding');
  }
  function editPosition(type, index, draft = null) {
    const { holdings, flips } = getState();
    const adding = draft !== null,
      item = draft ?? (type === 'flip' ? flips : holdings)[index];
    const content = document.createElement('div'),
      fields = document.createElement('div');
    fields.className = 'fields';
    const quantity = numberField(fields, 'Quantity', item.quantity);
    let unit, cost, automatic;
    if (type === 'holding') {
      const livePriced = isLivePricedItem(item.id, game.id);
      unit = numberField(fields, 'Unit price (GP)', item.unit, {
        readonly:
          item.id === 995 ||
          fixedItemPrice(item.id, game.id) !== null ||
          (livePriced && item.automatic),
      });
      if (livePriced) {
        const label = document.createElement('label');
        label.className = 'check';
        automatic = document.createElement('input');
        automatic.type = 'checkbox';
        automatic.checked = !!item.automatic;
        label.append(automatic, 'Automatic Wiki pricing');
        content.append(label);
        automatic.onchange = () => {
          unit.readOnly = automatic.checked;
          if (automatic.checked)
            unit.value = createHolding(item, isInvested(item)).unit ?? '';
        };
        cost = numberField(fields, 'Cost per item (GP, optional)', item.cost, {
          optional: true,
        });
      }
    }
    content.prepend(fields);
    content.append(
      emptyMessage(
        type === 'holding'
          ? editorPriceDetail(item)
          : 'Trading capital uses the latest buy/sell midpoint, or single available quote, × quantity.',
      ),
    );
    const actions = document.createElement('div');
    actions.className = 'editor-actions';
    const action = (text, handler, danger = false) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = text;
      if (danger) button.className = 'danger';
      button.onclick = handler;
      actions.append(button);
    };
    if (adding)
      action('Back to search', () =>
        searchDialog(type === 'flip' ? 'flipping' : 'holdings'),
      );
    content.append(actions);
    openDialog({
      title: (adding ? 'Add ' : 'Edit ') + item.name,
      content,
      submitLabel: adding
        ? type === 'flip'
          ? 'Add flip'
          : 'Add item'
        : 'Save changes',
      returnFocus: adding
        ? $(type === 'flip' ? 'addFlip' : 'addHolding')
        : positionFocus(type, index, item),
      onSubmit() {
        const count = whole(quantity, 'quantity');
        if (type === 'flip') {
          if (adding) {
            if (!addFlip(item, count)) throw Error($('status').textContent);
          } else {
            const next = editedFlips();
            next[index].quantity = count;
            saveFlips(readFlips(next));
            renderFlips();
          }
        } else {
          const next = editedHoldings(),
            quoted = automatic?.checked
              ? createHolding(item, isInvested(item))
              : null;
          const price = quoted ? quoted.unit : whole(unit, 'unit price');
          const basis = cost ? whole(cost, 'cost', true) : (item.cost ?? null);
          if (adding) {
            if (
              !addItem(item, isInvested(item), basis, {
                quantity: count,
                unit: price,
                automatic: !!automatic?.checked,
              })
            )
              throw Error($('status').textContent);
            return;
          }
          next[index] = {
            ...next[index],
            quantity: count,
            unit: price,
            automatic: !!automatic?.checked,
            cost: basis,
          };
          if (quoted) {
            next[index].tradeTime = quoted.tradeTime;
            next[index].method = quoted.method;
          }
          if (
            !Number.isSafeInteger(count * price) ||
            !Number.isSafeInteger(total(next))
          )
            throw Error('Total too large');
          savePortfolio({ holdings: next });
          renderEditor();
        }
        if (!adding) status(item.name + ' saved locally');
      },
    });
  }
  function throwDialogError(message) {
    const error = document.querySelector('.app-dialog .dialog-error');
    error.textContent = message;
    error.hidden = false;
  }
  function saleDialog(index) {
    const { holdings } = getState();
    const holding = holdings[index],
      content = document.createElement('div');
    const quantity = numberField(content, 'Quantity sold', holding.quantity, {
      min: 1,
      max: holding.quantity,
    });
    const price = numberField(
      content,
      'Sale price per item (GP)',
      holding.unit,
    );
    const directLabel = document.createElement('label'),
      direct = document.createElement('input');
    directLabel.className = 'check';
    direct.type = 'checkbox';
    directLabel.append(direct, 'Direct player trade (tax-free)');
    content.append(directLabel);
    const preview = document.createElement('dl');
    preview.className = 'sales-values sale-preview';
    preview.setAttribute('aria-live', 'polite');
    preview.innerHTML =
      '<div><dt class="muted">Gross proceeds</dt><dd data-sale-gross></dd></div><div><dt class="muted">GE tax</dt><dd data-sale-tax></dd></div><div><dt class="muted">Net proceeds</dt><dd data-sale-net></dd></div>';
    content.append(preview);
    const updatePreview = () => {
      let amounts;
      try {
        if (!quantity.validity.valid || !price.validity.valid)
          throw Error('Invalid sale');
        amounts = saleAmounts({
          game: game.id,
          id: holding.id,
          price: whole(price, 'sale price'),
          quantity: whole(quantity, 'quantity sold'),
          channel: direct.checked ? 'direct' : 'ge',
        });
      } catch {
        amounts = null;
      }
      for (const key of ['gross', 'tax', 'net'])
        preview.querySelector('[data-sale-' + key + ']').textContent = amounts
          ? amounts[key].toLocaleString('en-US') + ' GP'
          : '—';
    };
    quantity.oninput = price.oninput = direct.onchange = updatePreview;
    updatePreview();
    content.append(
      emptyMessage(
        holding.cost == null
          ? 'Cost basis unknown. Proceeds are added to Owned Coins.'
          : 'Cost: ' +
              gp(holding.cost) +
              ' GP/item. Proceeds are added to Owned Coins.',
      ),
    );
    openDialog({
      title: 'Sell ' + holding.name,
      content,
      submitLabel: 'Record sale',
      returnFocus: positionFocus('holding', index, holding),
      onSubmit() {
        const count = whole(quantity, 'quantity sold');
        whole(price, 'sale price');
        if (
          !sellHolding(
            index,
            count,
            price.value,
            direct.checked ? 'direct' : 'ge',
          )
        )
          throw Error($('status').textContent);
      },
    });
  }
  function searchDialog(view) {
    const content = document.createElement('div'),
      form = document.createElement('form');
    form.innerHTML =
      '<label for="itemSearch">Search RuneScape items</label><div class="search-fields"><input id="itemSearch" type="search" placeholder="Item name or ID" autocomplete="off"><button type="submit">Search</button></div>';
    if (view === 'holdings') {
      form.insertAdjacentHTML(
        'beforeend',
        '<label for="holdingDestination">Add to</label><select id="holdingDestination"><option value="invested">Invested</option><option value="owned">Owned</option></select>',
      );
      form.querySelector('select').value = addToInvestments()
        ? 'invested'
        : 'owned';
      form.querySelector('select').onchange = () => searchItems(view);
    }
    const input = form.querySelector('input');
    input.dataset.view = view;
    input.oninput = () => searchItems(view);
    form.onsubmit = (event) => {
      event.preventDefault();
      searchItems(view);
    };
    const message = emptyMessage('Search the Wiki catalog by name or ID.');
    message.id = 'searchStatus';
    message.setAttribute('role', 'status');
    const results = document.createElement('div');
    results.id = 'searchResults';
    content.append(form, message, results);
    openDialog({
      title: view === 'flipping' ? 'Add active flip' : 'Add tracked item',
      content,
      returnFocus: $(view === 'flipping' ? 'addFlip' : 'addHolding'),
    });
  }
  $('addHolding').onclick = () => searchDialog('holdings');
  $('addFlip').onclick = () => searchDialog('flipping');
  return { editPosition, saleDialog, searchDialog, positionFocus };
}
