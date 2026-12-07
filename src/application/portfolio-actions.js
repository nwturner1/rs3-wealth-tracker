import {
  INVESTMENTS,
  cachedTrades,
  fixedItemPrice,
  hasHolding,
  holdingsValue,
  isInvested,
  isLivePricedItem,
  marketValuation,
  ownedCategory,
  readFlips,
  saleAmounts,
  tradingCapital,
} from '../domain/portfolio.js';

// Operations read a portfolio and submit a detached proposal. Only the supplied
// commit boundary may publish it. Undo changes follow a successful commit.
export function createPortfolioActions({
  game,
  getPortfolio,
  getMarket,
  commit,
  createId = () => crypto.randomUUID(),
  now = () => new Date(),
}) {
  let undoHistory = [],
    removedFlip = null;
  const editedHoldings = () =>
    getPortfolio().holdings.map((item) => ({ ...item }));
  const editedFlips = () =>
    readFlips(getPortfolio().flips.map((item) => ({ ...item })));
  const total = (
    items = getPortfolio().holdings,
    positions = getPortfolio().flips,
  ) =>
    holdingsValue(items) +
    tradingCapital(positions, getMarket(), undefined, game.id);
  function checkTotal(items, positions) {
    if (!Number.isSafeInteger(total(items, positions)))
      throw Error('Total too large');
  }
  function createHolding(item, invested, buyPrice = null) {
    const market = getMarket(),
      automatic = isLivePricedItem(item.id, game.id);
    const quote = automatic
      ? marketValuation(
          cachedTrades(item.id, market, game.id),
          now().getTime() / 1000,
          market?.valuations?.[item.id] ?? {
            unit: item.unit,
            time: item.tradeTime,
            method: item.method,
          },
        )
      : null;
    return {
      id: item.id,
      name: item.name,
      category: invested ? INVESTMENTS : ownedCategory(item.id, game.id),
      quantity: 1,
      unit: automatic
        ? quote.unit
        : item.id === 995
          ? 1
          : (fixedItemPrice(item.id, game.id) ?? item.unit ?? null),
      automatic,
      cost: buyPrice,
      ...(quote?.time ? { tradeTime: quote.time, method: quote.method } : {}),
    };
  }
  function addItem(item, invested, buyPrice = null, details = {}) {
    if (item.id === 995)
      throw Error(
        'Coins is included automatically. Edit its balance in Long-term Holdings.',
      );
    if (hasHolding(getPortfolio().holdings, item.id, invested))
      throw Error(item.name + ' is already tracked in this section');
    if (buyPrice !== null && (!Number.isSafeInteger(buyPrice) || buyPrice < 0))
      throw Error('Use nonnegative whole GP for cost per item');
    const holding = { ...createHolding(item, invested, buyPrice), ...details };
    if (holding.id === 995) {
      holding.unit = 1;
      holding.automatic = false;
    }
    if (
      !Number.isSafeInteger(holding.quantity) ||
      holding.quantity < 0 ||
      (!(holding.automatic && holding.unit === null) &&
        (!Number.isSafeInteger(holding.unit) || holding.unit < 0))
    )
      throw Error('Use nonnegative whole GP and quantities');
    const next = [holding, ...editedHoldings()];
    if (!Number.isSafeInteger(holding.quantity * holding.unit))
      throw Error('Total too large');
    checkTotal(next);
    commit({ holdings: next });
    return holding;
  }
  function moveHolding(index) {
    const copy = editedHoldings(),
      item = copy[index];
    if (!item) throw Error('Holding unavailable');
    if (item.id === 995)
      throw Error('Coins cannot be moved. Edit its balance instead.');
    const invested = !isInvested(item),
      destination = invested ? 'Invested' : 'Owned';
    if (hasHolding(copy, item.id, invested))
      throw Error(
        item.name +
          ' is already in ' +
          destination +
          '. Edit the two quantities to reallocate it.',
      );
    if (invested) {
      item.ownedCategory = item.category;
      item.category = INVESTMENTS;
    } else {
      item.category = item.ownedCategory ?? ownedCategory(item.id, game.id);
      delete item.ownedCategory;
    }
    checkTotal(copy);
    commit({ holdings: copy });
    return { item, destination };
  }
  function removeItem(index) {
    const copy = editedHoldings(),
      item = copy[index];
    if (!item) throw Error('Holding unavailable');
    if (item.id === 995)
      throw Error('Coins cannot be removed. Set its balance to zero instead.');
    copy.splice(index, 1);
    commit({ holdings: copy });
    undoHistory.push({ item, index, isSell: false });
    return item;
  }
  function sellHolding(index, quantity = null, input = null, channel = 'ge') {
    const copy = editedHoldings(),
      holding = copy[index];
    if (!holding || holding.id === 995) throw Error('Choose an item to sell');
    quantity ??= holding.quantity;
    if (
      !Number.isSafeInteger(quantity) ||
      quantity <= 0 ||
      quantity > holding.quantity
    )
      throw Error(
        'Use a positive quantity no greater than the holding quantity',
      );
    if (input === null) return null;
    if (!/^\d+$/.test(String(input).trim()))
      throw Error('Use nonnegative whole GP for the sale price');
    const price = Number(input),
      amounts = saleAmounts({
        game: game.id,
        id: holding.id,
        price,
        quantity,
        channel,
      }),
      amount = amounts.net;
    const costAmount = holding.cost == null ? null : holding.cost * quantity;
    if (costAmount !== null && !Number.isSafeInteger(costAmount))
      throw Error('Cost amount too large');
    const partial = quantity < holding.quantity;
    if (partial)
      copy[index] = { ...holding, quantity: holding.quantity - quantity };
    else copy.splice(index, 1);
    const cash = copy.find((item) => item.id === 995 && !isInvested(item)),
      createdCash = !cash && amount > 0;
    if (cash) {
      if (!Number.isSafeInteger(cash.quantity + amount))
        throw Error('Total too large');
      cash.quantity += amount;
    } else if (amount > 0)
      copy.push({
        id: 995,
        name: 'Coins',
        category: ownedCategory(995, game.id),
        quantity: amount,
        unit: 1,
        automatic: false,
      });
    checkTotal(copy);
    const sale = {
      saleId: createId(),
      date: now().toISOString(),
      id: holding.id,
      name: holding.name,
      category: holding.category,
      quantity,
      price,
      cost: holding.cost ?? null,
      tax: amounts.tax,
      channel,
    };
    commit({ holdings: copy, sales: [...getPortfolio().sales, sale] });
    undoHistory.push({
      item: { ...holding, quantity },
      index,
      isSell: true,
      amount,
      createdCash,
      partial,
      saleId: sale.saleId,
    });
    return { holding, amount, tax: amounts.tax, costAmount };
  }
  function undoRemove() {
    const removed = undoHistory.at(-1);
    if (!removed) return null;
    const copy = editedHoldings(),
      holding = removed.item;
    const existing = copy.find(
      (item) =>
        item.id === holding.id && isInvested(item) === isInvested(holding),
    );
    if (existing && (!removed.isSell || !removed.partial))
      throw Error('This item is already tracked in that section');
    if (removed.isSell && removed.amount > 0) {
      const cashIndex = copy.findIndex(
          (item) => item.id === 995 && !isInvested(item),
        ),
        cash = copy[cashIndex];
      if (!cash || cash.quantity < removed.amount)
        throw Error('Not enough Coins to undo this sale');
      cash.quantity -= removed.amount;
      if (removed.createdCash && cash.quantity === 0) copy.splice(cashIndex, 1);
    }
    if (existing) {
      if (!Number.isSafeInteger(existing.quantity + holding.quantity))
        throw Error('Quantity too large');
      existing.quantity += holding.quantity;
    } else copy.splice(removed.index, 0, { ...holding });
    checkTotal(copy);
    commit({
      holdings: copy,
      sales: removed.isSell
        ? getPortfolio().sales.filter((sale) => sale.saleId !== removed.saleId)
        : getPortfolio().sales,
    });
    undoHistory.pop();
    return removed;
  }
  function saveFlips(positions) {
    checkTotal(undefined, positions);
    commit({ flips: positions });
  }
  function addFlip(item, quantity = 1) {
    if (getPortfolio().flips.some((flip) => flip.id === item.id)) return false;
    const positions = editedFlips();
    positions.unshift({
      id: item.id,
      name: item.name,
      quantity,
      buy: null,
      target: null,
    });
    saveFlips(readFlips(positions));
    return true;
  }
  function removeFlip(index) {
    const positions = editedFlips(),
      [item] = positions.splice(index, 1);
    if (!item) throw Error('Flip unavailable');
    saveFlips(positions);
    removedFlip = { item, index };
    return item;
  }
  function undoFlipRemove() {
    if (!removedFlip) return null;
    const { item, index } = removedFlip;
    if (getPortfolio().flips.some((flip) => flip.id === item.id))
      throw Error('This item is already tracked under Flipping');
    const positions = editedFlips();
    positions.splice(index, 0, item);
    saveFlips(positions);
    removedFlip = null;
    return item;
  }
  function reorderItems(type, from, to) {
    const items = type === 'flip' ? editedFlips() : editedHoldings();
    items.splice(to, 0, items.splice(from, 1)[0]);
    if (type === 'flip') saveFlips(items);
    else {
      checkTotal(items);
      commit({ holdings: items });
    }
  }
  return {
    createHolding,
    editedHoldings,
    editedFlips,
    addItem,
    moveHolding,
    removeItem,
    sellHolding,
    undoRemove,
    saveFlips,
    addFlip,
    removeFlip,
    undoFlipRemove,
    reorderItems,
    get undoHistory() {
      return undoHistory;
    },
    get removedFlip() {
      return removedFlip;
    },
    resetUndo() {
      undoHistory = [];
      removedFlip = null;
    },
  };
}
