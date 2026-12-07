const TRADING_CAPITAL = 5,
  OTHER_HOLDINGS = 7;
export const INVESTMENTS = 4;
const games = {
  rs3: {
    id: 'rs3',
    name: 'RuneScape 3',
    tag: 'RS3',
    market: 'rs',
    iconMarket: 'rs',
    wiki: 'runescape.wiki',
  },
  osrs: {
    id: 'osrs',
    name: 'Old School RuneScape',
    tag: 'OSRS',
    market: 'osrs',
    iconMarket: 'oldschool',
    wiki: 'oldschool.runescape.wiki',
  },
};
export const trackerGame = (id) => (id === 'osrs' ? games.osrs : games.rs3);
export const MAX_QUOTE_AGE = 7 * 86400;
const holdingColors = ['#16803d', '#ef4444', '#8b5cf6', '#be185d', '#0f766e'];
const chartGroups = [
  { group: 'cash', label: 'Cash', color: '#d9aa20' },
  { group: 'investments', label: 'Investments', color: '#0891b2' },
  { group: 'trading', label: 'GE trading capital', color: '#2563eb' },
];

const template = [
  { id: 1044, name: 'Green partyhat', category: 0 },
  { id: 1057, name: "Red Hallowe'en mask", category: 1 },
  { id: 1050, name: 'Santa hat', category: 2 },
  { id: 995, name: 'Coins', category: 3 },
  { id: 12183, name: 'Spirit shards', category: 3 },
  { id: 19311, name: 'Third age druidic cloak', category: 6 },
  { id: 10348, name: 'Third age platebody', category: 6 },
  { id: 10346, name: 'Third age platelegs', category: 6 },
  { id: 10338, name: 'Third age robe top', category: 6 },
  { id: 10340, name: 'Third age robe', category: 6 },
  { id: 10344, name: 'Third age amulet', category: 6 },
  { id: 10352, name: 'Third age kiteshield', category: 6 },
];

export const isInvested = (holding) => holding.category === INVESTMENTS;
export const isLivePricedItem = (id, game = 'rs3') =>
  id !== 995 && !(game === 'rs3' && id === 12183);
export const fixedItemPrice = (id, game = 'rs3') =>
  game === 'rs3' && id === 12183 ? 25 : null;
export const hasHolding = (items, id, invested) =>
  items.some((item) => item.id === id && isInvested(item) === invested);
export const defaultCoins = () => ({
  id: 995,
  name: 'Coins',
  category: 3,
  quantity: 0,
  unit: 1,
  automatic: false,
});
export function ownedCategory(id, game = 'rs3') {
  if (id === 995) return 3;
  return game === 'rs3'
    ? (template.find((item) => item.id === id)?.category ?? OTHER_HOLDINGS)
    : OTHER_HOLDINGS;
}
export const holdingsValue = (items) =>
  items.reduce(
    (sum, item) => sum + (item.unit === null ? 0 : item.unit * item.quantity),
    0,
  );

function holdingGroup(item, game) {
  if (isInvested(item)) return 'investments';
  if (item.id === 995 || (game === 'rs3' && item.id === 12183)) return 'cash';
  return 'owned';
}
export function portfolioValues(holdings, trading, game = 'rs3') {
  const values = { owned: 0, cash: 0, investments: 0, trading };
  for (const item of holdings)
    if (item.unit !== null)
      values[holdingGroup(item, game)] += item.unit * item.quantity;
  return {
    ...values,
    total: values.owned + values.cash + values.investments + values.trading,
  };
}

function validTrade(unit, time, now) {
  return (
    Number.isSafeInteger(unit) &&
    unit > 0 &&
    Number.isSafeInteger(time) &&
    time > 0 &&
    time <= now + 300
  );
}
const tradeSides = [
  ['Instant buy', 'high', 'highTime'],
  ['Instant sell', 'low', 'lowTime'],
];
export function reportedTrades(raw, now) {
  const trades = [];
  for (const [side, priceKey, timeKey] of tradeSides) {
    const unit = raw?.[priceKey],
      time = raw?.[timeKey];
    if (validTrade(unit, time, now)) trades.push({ unit, time, side });
  }
  return trades.sort((a, b) => b.time - a.time);
}
export function cachedTrades(id, quotes, game = 'rs3') {
  if (!isLivePricedItem(Number(id), game)) return [];
  if (quotes?.itemTrades) return quotes.itemTrades[id] ?? [];
  const trades = quotes?.trades?.filter((trade) => trade.id === id) ?? [];
  const latest = quotes?.latestTrades?.[id];
  return trades.length
    ? trades.sort((a, b) => b.time - a.time)
    : latest
      ? [latest]
      : [];
}
export function tradingCapital(
  positions,
  quotes,
  now = Date.now() / 1000,
  game = 'rs3',
) {
  return positions.reduce((sum, item) => {
    const price = itemValuation(
      item.id,
      cachedTrades(item.id, quotes, game),
      now,
      quotes?.valuations?.[item.id],
      game,
    );
    return sum + (price.unit === null ? 0 : price.unit * item.quantity);
  }, 0);
}
export function priceFromTrade(trade) {
  return trade
    ? {
        unit: trade.unit,
        time: trade.time,
        method: 'Latest ' + trade.side.toLowerCase(),
      }
    : null;
}

// Latest valid buy/sell midpoint; age only affects its visible quality label.
export function marketValuation(
  trades = [],
  now = Date.now() / 1000,
  fallback = null,
) {
  const valid = (Array.isArray(trades) ? trades : [])
    .filter((trade) => validTrade(trade?.unit, trade?.time, now))
    .sort((a, b) => b.time - a.time);
  const high = valid.find((trade) => trade.side === 'Instant buy'),
    low = valid.find((trade) => trade.side === 'Instant sell');
  const current =
    high && low
      ? {
          unit:
            Math.min(high.unit, low.unit) +
            Math.floor(Math.abs(high.unit - low.unit) / 2),
          time: Math.min(high.time, low.time),
          method: 'Midpoint',
        }
      : valid[0]
        ? priceFromTrade(valid[0])
        : null;
  if (current)
    return {
      ...current,
      status: current.time < now - MAX_QUOTE_AGE ? 'stale' : 'fresh',
      source: 'market',
    };
  if (Number.isSafeInteger(fallback?.unit) && fallback.unit > 0) {
    const time =
      Number.isFinite(fallback.time) &&
      fallback.time > 0 &&
      fallback.time <= now + 300
        ? fallback.time
        : null;
    return {
      unit: fallback.unit,
      time,
      method: fallback.method || 'Last known price',
      status: time && time < now - MAX_QUOTE_AGE ? 'stale' : 'saved',
      source: 'saved',
    };
  }
  return {
    unit: null,
    time: null,
    method: 'Unavailable',
    status: 'unavailable',
    source: null,
  };
}
export function itemValuation(
  id,
  trades,
  now = Date.now() / 1000,
  fallback = null,
  game = 'rs3',
) {
  const fixed = fixedItemPrice(id, game);
  return fixed === null
    ? marketValuation(trades, now, fallback)
    : {
        unit: fixed,
        time: null,
        method: 'Fixed price',
        status: 'saved',
        source: 'saved',
      };
}

// Price cache by item ID, shared by holdings and trading capital; no transaction tracking.
export function marketWithFallbacks(
  itemTrades,
  previous,
  ids,
  now = Date.now() / 1000,
  game = 'rs3',
) {
  const valuations = { ...previous?.valuations };
  for (const id of ids) {
    const fixed = fixedItemPrice(Number(id), game);
    if (fixed !== null) {
      valuations[id] = { unit: fixed, time: null, method: 'Fixed price' };
      continue;
    }
    const old =
      valuations[id] ?? marketValuation(cachedTrades(id, previous, game), now);
    const price = marketValuation(
      cachedTrades(id, { itemTrades }, game),
      now,
      old,
    );
    if (price.unit !== null)
      valuations[id] = {
        unit: price.unit,
        time: price.time,
        method: price.method,
      };
  }
  const liveTrades = Object.fromEntries(
    Object.entries(itemTrades).filter(([id]) =>
      isLivePricedItem(Number(id), game),
    ),
  );
  return { at: now * 1000, itemTrades: liveTrades, valuations };
}

export function holdingPriceUpdates(holdings, itemTrades, now, game = 'rs3') {
  const updates = [];
  for (const [index, item] of holdings.entries()) {
    if (!item.automatic || !isLivePricedItem(item.id, game)) continue;
    const price = marketValuation(itemTrades[item.id], now, {
      unit: item.unit,
      time: item.tradeTime,
      method: item.method,
    });
    if (
      price.unit !== null &&
      price.source === 'market' &&
      Number.isSafeInteger(price.unit * item.quantity)
    ) {
      const { unit, time, method } = price;
      updates[index] = { unit, time, method };
    }
  }
  return updates;
}
export function marketQuoteCounts(
  holdings,
  flips,
  market,
  now = Date.now() / 1000,
  game = 'rs3',
) {
  const tracked = new Set(
    [...holdings, ...flips]
      .filter((item) => isLivePricedItem(item.id, game))
      .map((item) => item.id),
  );
  const freshSince = now - MAX_QUOTE_AGE;
  const quoted = [...tracked].filter((id) => {
    const trade = cachedTrades(id, market, game)[0] ?? market?.prices?.[id];
    return trade?.time >= freshSince;
  }).length;
  return { quoted, tracked: tracked.size };
}
export function recentTrades(ids, market, game = 'rs3') {
  return [...ids]
    .flatMap((id) =>
      cachedTrades(id, market, game).map((trade) => ({ ...trade, id })),
    )
    .sort((a, b) => b.time - a.time);
}

export function buildChartEntries(holdings, values, limit, game = 'rs3') {
  const positions = holdings
    .map((item) => ({
      label: item.name,
      group: holdingGroup(item, game),
      value: item.unit * item.quantity,
    }))
    .filter((item) => item.value > 0)
    .sort((a, b) => b.value - a.value);
  const owned = positions.filter((item) => item.group === 'owned');
  const entries = owned.slice(0, limit).map((item, i) => ({
    ...item,
    color: holdingColors[i] ?? `hsl(${(i * 137.508) % 360}, 62%, 46%)`,
  }));
  for (const { group, label, color } of chartGroups) {
    entries.push({
      label,
      value: values[group],
      color,
      details: positions.filter((item) => item.group === group).slice(0, limit),
    });
  }
  const other = owned.slice(limit).reduce((sum, item) => sum + item.value, 0);
  entries.push({ label: 'Other holdings', value: other, color: '#a16207' });
  return entries
    .filter((entry) => entry.value > 0)
    .sort((a, b) => b.value - a.value);
}

export function readPortfolio(
  items,
  oldBalances = [],
  savedInvestmentGP = 0,
  game = 'rs3',
) {
  if (
    !Array.isArray(items) ||
    !Array.isArray(oldBalances) ||
    !Number.isSafeInteger(savedInvestmentGP) ||
    savedInvestmentGP < 0
  )
    throw Error('Invalid backup');
  const result = [],
    manual = [];
  let manualInvestmentGP = 0;
  for (const v of [...items, ...oldBalances]) {
    const unknown = v?.automatic && v.unit === null;
    if (
      !v ||
      typeof v.name !== 'string' ||
      !v.name.trim() ||
      v.name.length > 200 ||
      (!unknown && (!Number.isSafeInteger(v.unit) || v.unit < 0)) ||
      !Number.isSafeInteger(v.quantity) ||
      v.quantity < 0 ||
      (!unknown && !Number.isSafeInteger(v.unit * v.quantity))
    )
      throw Error('Invalid holding');
    const category =
      Number.isInteger(v.category) &&
      v.category >= 0 &&
      v.category <= OTHER_HOLDINGS
        ? v.category
        : OTHER_HOLDINGS;
    if (v.name === 'Investments' && !v.id) {
      manualInvestmentGP += v.unit * v.quantity;
      continue;
    }
    if (v.name === 'GE trading capital' && !v.id) {
      manual.push({
        name: v.name,
        category: TRADING_CAPITAL,
        unit: v.unit,
        quantity: v.quantity,
      });
      continue;
    }
    const original =
      game === 'rs3' ? template.find((h) => h.name === v.name) : null;
    const cash = ['Banked cash', 'Coin pouch'].includes(v.name),
      id = cash ? 995 : (v.id ?? original?.id);
    if (!Number.isSafeInteger(id) || id <= 0)
      throw Error('Each tracked item needs a RuneScape item ID');
    if ((cash || id === 995) && unknown) throw Error('Invalid Coins price');
    const fixed = fixedItemPrice(id, game);
    const item = {
      name: cash ? 'Coins' : v.name,
      id,
      category:
        category === TRADING_CAPITAL ? ownedCategory(id, game) : category,
      unit: cash
        ? 1
        : (fixed ??
          (id !== 995 && v.automatic && v.unit === 0 ? null : v.unit)),
      quantity: cash ? v.unit * v.quantity : v.quantity,
      automatic: id !== 995 && fixed === null && !!v.automatic,
    };
    if (v.cost != null) {
      if (!Number.isSafeInteger(v.cost) || v.cost < 0)
        throw Error('Invalid cost basis');
      item.cost = v.cost;
    } else if (v.cost === null) item.cost = null;
    if (
      isInvested(item) &&
      Number.isInteger(v.ownedCategory) &&
      v.ownedCategory >= 0 &&
      v.ownedCategory <= OTHER_HOLDINGS &&
      v.ownedCategory !== INVESTMENTS &&
      v.ownedCategory !== TRADING_CAPITAL
    )
      item.ownedCategory = v.ownedCategory;
    if (Number.isFinite(v.tradeTime)) {
      item.tradeTime = v.tradeTime;
      item.method = typeof v.method === 'string' ? v.method : '';
    }
    if (id === 995) {
      item.name = 'Coins';
      item.quantity = item.unit * item.quantity;
      item.unit = 1;
      const existing = result.find(
        (h) => h.id === 995 && isInvested(h) === isInvested(item),
      );
      if (existing) {
        existing.quantity += item.quantity;
        continue;
      }
    } else if (hasHolding(result, id, isInvested(item)))
      throw Error('Duplicate tracked item');
    result.push(item);
  }
  if (
    !Number.isSafeInteger(manualInvestmentGP) ||
    !Number.isSafeInteger(holdingsValue(result))
  )
    throw Error('Total too large');
  return {
    holdings: result,
    balances: manual,
    legacyInvestmentGP: manualInvestmentGP || savedInvestmentGP,
  };
}

export function readFlips(items) {
  if (!Array.isArray(items)) throw Error('Invalid active flips');
  const ids = new Set();
  return items.map((item) => {
    if (
      !item ||
      typeof item.name !== 'string' ||
      !item.name.trim() ||
      item.name.length > 200 ||
      !Number.isSafeInteger(item.id) ||
      item.id <= 0 ||
      item.id === 995 ||
      ids.has(item.id)
    )
      throw Error('Invalid or duplicate active flip');
    const { id, name, quantity, buy = null, target = null } = item;
    if (
      !Number.isSafeInteger(quantity) ||
      quantity < 0 ||
      [buy, target].some(
        (price) =>
          price !== null && (!Number.isSafeInteger(price) || price < 0),
      )
    )
      throw Error('Use nonnegative whole GP and quantities for active flips');
    ids.add(id);
    return { id, name, quantity, buy, target };
  });
}

export function saleValues(sale) {
  const proceeds = sale.price * sale.quantity - (sale.tax ?? 0),
    cost = sale.cost == null ? null : sale.cost * sale.quantity;
  const profit = cost === null ? null : proceeds - cost;
  return {
    proceeds,
    cost,
    profit,
    roi: cost > 0 ? (profit / cost) * 100 : null,
  };
}

// Wiki exemptions verified 2026-12-05; 45 pages / 48 tradeable IDs (energy doses).
// Sources and ID mapping: docs/valuation-and-tax.md.
const OSRS_TAX_EXEMPT = new Set([
  233, 315, 329, 347, 351, 355, 361, 365, 379, 558, 806, 807, 808, 882, 884,
  886, 952, 1733, 1735, 1755, 1785, 1891, 2140, 2142, 2309, 2327, 2347, 2552,
  3008, 3010, 3012, 3014, 3853, 5325, 5329, 5331, 5341, 5343, 8007, 8008, 8009,
  8010, 8011, 8013, 8794, 13190, 28790, 28824,
]);
export function saleAmounts({
  game = 'rs3',
  id,
  price,
  quantity,
  channel = 'ge',
}) {
  if (
    !['rs3', 'osrs'].includes(game) ||
    !['ge', 'direct'].includes(channel) ||
    !Number.isSafeInteger(id) ||
    id <= 0 ||
    !Number.isSafeInteger(price) ||
    price < 0 ||
    !Number.isSafeInteger(quantity) ||
    quantity <= 0 ||
    !Number.isSafeInteger(price * quantity)
  )
    throw Error('Invalid sale amount');
  const gross = price * quantity,
    exempt =
      channel === 'direct' ||
      (game === 'osrs' ? OSRS_TAX_EXEMPT.has(id) : id === 29492);
  const perItem = exempt
    ? 0
    : Math.min(Math.floor(price / 50), game === 'osrs' ? 5_000_000 : Infinity);
  const tax = perItem * quantity;
  return { gross, tax, net: gross - tax };
}

export function salesSummary(sales) {
  let proceeds = 0,
    cost = 0,
    profit = 0,
    known = 0;
  for (const sale of sales) {
    const values = saleValues(sale);
    proceeds += values.proceeds;
    if (values.cost !== null) {
      cost += values.cost;
      profit += values.profit;
      known++;
    }
  }
  return {
    proceeds,
    profit: known ? profit : null,
    roi: cost > 0 ? (profit / cost) * 100 : null,
  };
}

export function readSales(sales) {
  if (!Array.isArray(sales)) throw Error('Invalid sales history');
  const ids = new Set();
  return sales.map((sale) => {
    if (
      !sale ||
      typeof sale.saleId !== 'string' ||
      !sale.saleId ||
      sale.saleId.length > 128 ||
      ids.has(sale.saleId) ||
      typeof sale.date !== 'string' ||
      !Number.isFinite(Date.parse(sale.date)) ||
      typeof sale.name !== 'string' ||
      !sale.name.trim() ||
      sale.name.length > 200 ||
      !Number.isSafeInteger(sale.id) ||
      sale.id <= 0 ||
      sale.id === 995 ||
      !Number.isInteger(sale.category) ||
      sale.category < 0 ||
      sale.category > OTHER_HOLDINGS ||
      !Number.isSafeInteger(sale.quantity) ||
      sale.quantity <= 0 ||
      !Number.isSafeInteger(sale.price) ||
      sale.price < 0 ||
      !Number.isSafeInteger(sale.price * sale.quantity) ||
      (sale.cost != null &&
        (!Number.isSafeInteger(sale.cost) ||
          sale.cost < 0 ||
          !Number.isSafeInteger(sale.cost * sale.quantity)))
    )
      throw Error('Invalid sale');
    ids.add(sale.saleId);
    const {
      saleId,
      date,
      id,
      name,
      category,
      quantity,
      price,
      cost = null,
    } = sale;
    const result = { saleId, date, id, name, category, quantity, price, cost };
    if (Object.hasOwn(sale, 'tax') || Object.hasOwn(sale, 'channel')) {
      if (
        !Number.isSafeInteger(sale.tax) ||
        sale.tax < 0 ||
        sale.tax > price * quantity ||
        !['ge', 'direct'].includes(sale.channel) ||
        (sale.channel === 'direct' && sale.tax !== 0)
      )
        throw Error('Invalid sale tax');
      result.tax = sale.tax;
      result.channel = sale.channel;
    }
    return result;
  });
}
