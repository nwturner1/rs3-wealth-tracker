import { build } from 'esbuild';
import {
  cp,
  mkdir,
  rm,
  copyFile,
  readFile,
  writeFile,
  readdir,
} from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assetMetadata } from './assets.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = resolve(root, 'dist');
if (dirname(output) !== resolve(root))
  throw Error('Invalid build output directory');
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await cp(resolve(root, 'public'), output, { recursive: true });
const options = {
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['safari16', 'chrome109'],
};
const dialog = resolve(root, 'src/ui/components/dialog.js');
await build({
  ...options,
  entryPoints: [resolve(root, 'src/app.js')],
  outfile: resolve(output, 'app.js'),
  plugins: [
    {
      name: 'shared-dialog',
      setup(builder) {
        builder.onResolve({ filter: /dialog\.js$/ }, (args) => {
          if (
            args.kind !== 'entry-point' &&
            resolve(args.resolveDir, args.path) === dialog
          )
            return { path: './shared-dialog.js', external: true };
        });
      },
    },
  ],
});
await build({
  ...options,
  entryPoints: [dialog],
  outfile: resolve(output, 'shared-dialog.js'),
});
await build({
  ...options,
  stdin: {
    contents: "export { PublicClientApplication } from '@azure/msal-browser';",
    resolveDir: root,
  },
  minify: true,
  legalComments: 'eof',
  outfile: resolve(output, 'vendor/msal-browser.js'),
});
await build({
  ...options,
  entryPoints: [resolve(root, 'src/backup/onedrive/redirect-entry.js')],
  minify: true,
  legalComments: 'eof',
  outfile: resolve(output, 'vendor/msal-redirect.js'),
});
await copyFile(
  resolve(root, 'node_modules/@azure/msal-browser/LICENSE'),
  resolve(output, 'vendor/MSAL-LICENSE.txt'),
);

const files = new Map();
async function collect(directory = '') {
  for (const entry of await readdir(resolve(output, directory), {
    withFileTypes: true,
  })) {
    const name = directory ? directory + '/' + entry.name : entry.name;
    if (entry.isDirectory()) await collect(name);
    else files.set(name, await readFile(resolve(output, name)));
  }
}
await collect();
const { version, cache } = assetMetadata(files);
for (const name of ['index.html', 'sw.js'])
  await writeFile(
    resolve(output, name),
    files
      .get(name)
      .toString()
      .replaceAll('__VERSION__', version)
      .replace('__PRECACHE__', JSON.stringify(cache)),
  );
console.log('Static GitHub Pages build created in dist/.');
