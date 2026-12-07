import { hasHolding } from '../../domain/portfolio.js';

export function createItemSearch({
  $,
  getState,
  itemCatalog,
  addToInvestments,
  editPosition,
  createHolding,
  itemLabel,
  document = globalThis.document,
}) {
  const normalize = (s) =>
    String(s)
      .toLowerCase()
      .replace(/3rd/g, 'third')
      .replace(/[^a-z0-9]/g, '');
  async function searchItems(view) {
    const isFlip = view === 'flipping';
    const input = $('itemSearch'),
      box = $('searchResults'),
      message = $('searchStatus');
    if (!input || input.dataset.view !== view) return;
    const query = input.value.trim();
    box.replaceChildren();
    const term = normalize(query),
      isId = /^\d+$/.test(query);
    if (!isId && term.length < 2) {
      message.textContent = 'Enter at least two characters, or an item ID.';
      return;
    }
    message.textContent = 'Searching item catalog…';
    try {
      const items = await itemCatalog();
      if (!input.isConnected || input.value.trim() !== query) return;
      const matches = items
        .filter(
          (x) =>
            x.id !== 995 &&
            (isId ? x.id === Number(query) : normalize(x.name).includes(term)),
        )
        .sort(
          (a, b) =>
            Number(normalize(b.name) === term) -
              Number(normalize(a.name) === term) ||
            a.name.localeCompare(b.name),
        );
      const { holdings, flips } = getState();
      const tracked = isFlip ? flips : holdings;
      const invested = addToInvestments();
      const destination = invested ? 'Invested' : 'Owned';
      box.replaceChildren();
      message.textContent = matches.length
        ? `${Math.min(matches.length, 20)} of ${matches.length} matches`
        : 'No matching items.';
      for (const item of matches.slice(0, 20)) {
        const row = document.createElement('div'),
          button = document.createElement('button');
        row.className = 'search-result';
        button.type = 'button';
        button.disabled = isFlip
          ? tracked.some((h) => h.id === item.id)
          : hasHolding(tracked, item.id, invested);
        button.textContent = button.disabled
          ? 'Tracked'
          : isFlip
            ? 'Add'
            : 'Add to ' + destination;
        button.setAttribute(
          'aria-label',
          (button.disabled ? 'Tracked ' : 'Add ') +
            item.name +
            (isFlip ? '' : ' to ' + destination),
        );
        button.onclick = () => {
          if (!button.isConnected) return;
          editPosition(
            isFlip ? 'flip' : 'holding',
            -1,
            isFlip
              ? {
                  id: item.id,
                  name: item.name,
                  quantity: 1,
                  buy: null,
                  target: null,
                }
              : createHolding(item, invested),
          );
        };
        row.append(itemLabel(item), button);
        box.append(row);
      }
    } catch (e) {
      if (input.value.trim() === query)
        message.textContent =
          'Item search unavailable. Try Search again when online. (' +
          e.message +
          ')';
    }
  }
  return { searchItems };
}
