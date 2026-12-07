import { build } from 'esbuild';
import { cp, mkdir, rm, copyFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = resolve(root, 'dist');
if (dirname(output) !== resolve(root)) throw Error('Invalid build output directory');
await mkdir(resolve(root, 'vendor'), { recursive: true });
await build({ stdin: { contents: "export { PublicClientApplication } from '@azure/msal-browser';", resolveDir: root }, bundle: true, format: 'esm', platform: 'browser', target: ['safari16', 'chrome109'], minify: true, legalComments: 'eof', outfile: resolve(root, 'vendor/msal-browser.js') });
await build({ entryPoints: [resolve(root, 'redirect-entry.js')], bundle: true, format: 'esm', platform: 'browser', target: ['safari16', 'chrome109'], minify: true, legalComments: 'eof', outfile: resolve(root, 'vendor/msal-redirect.js') });
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
const files = ['index.html', 'redirect.html', 'style.css', 'app.js', 'portfolio.js', 'portfolio-storage.js', 'shared-dialog.js', 'app-updates.js', 'backup-autosave.js', 'backup-controls.js', 'cloud-backup.js', 'onedrive-auth.js', 'onedrive-provider.js', 'onedrive-backup.js', 'sw.js', 'manifest.webmanifest', 'example-portfolio.json', 'icon-192.png', 'icon-512.png'];
for (const file of files) await copyFile(resolve(root, file), resolve(output, file));
for (const directory of ['screenshots', 'vendor']) await cp(resolve(root, directory), resolve(output, directory), { recursive: true });
await copyFile(resolve(root, 'node_modules/@azure/msal-browser/LICENSE'), resolve(output, 'vendor/MSAL-LICENSE.txt'));
console.log('Static GitHub Pages build created in dist/.');
