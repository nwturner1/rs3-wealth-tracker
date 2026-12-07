import { createHash } from 'node:crypto';

export function assetMetadata(files) {
  const names = [...files.keys()].sort();
  const hash = createHash('sha256');
  for (const name of names)
    hash.update(name).update('\0').update(files.get(name)).update('\0');
  // Numeric versions are also recognized by older installed app-update checks.
  const version = String(parseInt(hash.digest('hex').slice(0, 12), 16) + 106);
  const excluded = new Set([
    'sw.js',
    'redirect.html',
    'vendor/msal-redirect.js',
    'vendor/MSAL-LICENSE.txt',
  ]);
  const cache = [
    './',
    ...names
      .filter((name) => !excluded.has(name))
      .map(
        (name) =>
          './' +
          name +
          (name === 'app.js' || name === 'style.css' ? '?v=' + version : ''),
      ),
  ];
  return { version, cache };
}
