export function createItemLabel({ game, document = globalThis.document }) {
  function itemLabel(item) {
    const tradeable = item.id !== 995;
    const label = document.createElement('span'),
      icon = document.createElement('span'),
      image = document.createElement('img'),
      name = document.createElement(tradeable ? 'a' : 'span');
    label.className = 'item-label';
    if (tradeable) {
      name.href =
        'https://prices.runescape.wiki/' + game.market + '/item/' + item.id;
      name.target = '_blank';
      name.rel = 'noopener noreferrer';
    }
    icon.className = 'item-icon';
    icon.setAttribute('aria-hidden', 'true');
    image.alt = '';
    image.width = 28;
    image.height = 28;
    image.loading = 'eager';
    image.decoding = 'async';
    image.referrerPolicy = 'no-referrer';
    image.onload = () => icon.classList.add('loaded');
    image.onerror = () => image.remove();
    image.src =
      item.id === 995
        ? './coins-10000.png'
        : 'https://secure.runescape.com/m=itemdb_' +
          game.iconMarket +
          '/obj_sprite.gif?id=' +
          item.id;
    name.textContent = item.name;
    icon.append(image);
    label.append(icon, name);
    return label;
  }
  return { itemLabel };
}
