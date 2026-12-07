import { isInvested } from '../domain/portfolio.js';

export function backupPortfolios(backup) {
  if (!backup || typeof backup !== 'object' || Array.isArray(backup))
    throw Error('Invalid backup');
  const source = Object.hasOwn(backup, 'portfolios')
    ? backup.portfolios
    : { [backup.game ?? 'rs3']: backup };
  if (!source || typeof source !== 'object' || Array.isArray(source))
    throw Error('Invalid backup');
  const portfolios = {};
  for (const [id, portfolio] of Object.entries(source)) {
    if (id !== 'rs3' && id !== 'osrs')
      throw Error('Unrecognized game in backup');
    if (portfolio === null) continue;
    if (!Array.isArray(portfolio?.holdings))
      throw Error('Invalid portfolio in backup');
    portfolios[id] = portfolio;
  }
  if (!Object.keys(portfolios).length) throw Error('No portfolios in backup');
  return portfolios;
}

// Compare user data independently of automatic prices and generated wealth snapshots.
export function backupEditSignature(
  text,
  { includeDefaultCoins = false } = {},
) {
  if (text === null) return null;
  const portfolios = backupPortfolios(JSON.parse(text));
  const canonical = (value) =>
    Array.isArray(value)
      ? value.map(canonical)
      : value && typeof value === 'object'
        ? Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((key) => [key, canonical(value[key])]),
          )
        : value;
  const comparable = Object.fromEntries(
    Object.entries(portfolios).map(([game, portfolio]) => {
      const { history, ...data } = portfolio;
      return [
        game,
        {
          ...data,
          holdings: data.holdings
            .filter(
              (item) =>
                includeDefaultCoins ||
                item.id !== 995 ||
                item.quantity !== 0 ||
                isInvested(item),
            )
            .map((item) => {
              if (!item.automatic) return item;
              const { unit, tradeTime, method, ...holding } = item;
              return holding;
            }),
        },
      ];
    }),
  );
  return JSON.stringify(canonical(comparable));
}
export function sameBackupEdits(left, right) {
  try {
    return backupEditSignature(left) === backupEditSignature(right);
  } catch {
    return false;
  }
}
