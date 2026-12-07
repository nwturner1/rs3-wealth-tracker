const origin = 'https://nwturner1.github.io/rs3-wealth-tracker/';
const sdk = `
const account = { homeAccountId: window.testStorage.getItem('test-msal-id') || 'personal.test', username: 'test@example.com' };
export class PublicClientApplication {
  constructor(config) { this.config = config; window.testMsalConfig = config; }
  async initialize() {}
  async handleRedirectPromise() {
    if (sessionStorage.getItem('test-return-error')) { sessionStorage.removeItem('test-return-error'); throw Error('login_required'); }
    if (sessionStorage.getItem('test-return')) { sessionStorage.removeItem('test-return'); return { account, accessToken: 'test-token' }; }
    return null;
  }
  getAllAccounts() { return window.testStorage.getItem('test-msal-account') ? [account] : []; }
  setActiveAccount() {}
  async acquireTokenSilent() {
    while (window.testStorage.getItem('test-auth-hold')) await new Promise(resolve => setTimeout(resolve, 20));
    if (window.testStorage.getItem('test-auth-fail')) throw Error('interaction_required');
    return { account, accessToken: 'test-token' };
  }
  async loginRedirect(request) {
    while (window.testStorage.getItem('test-redirect-hold')) await new Promise(resolve => setTimeout(resolve, 20));
    if (request.onRedirectNavigate && request.onRedirectNavigate() === false) return;
    const calls = JSON.parse(window.testStorage.getItem('test-auth-redirects') || '[]');
    calls.push({ prompt: request.prompt, scopes: request.scopes, redirectUri: this.config.auth.redirectUri });
    window.testStorage.setItem('test-auth-redirects', JSON.stringify(calls));
    if (request.prompt === 'none' && window.testStorage.getItem('test-auth-fail')) sessionStorage.setItem('test-return-error', '1');
    else { window.testStorage.setItem('test-msal-account', 'yes'); sessionStorage.setItem('test-return', '1'); }
    // Simulate a completed Microsoft round trip; real bridge handling has separate build/unit coverage.
    location.reload();
  }
  async clearCache() { window.testStorage.removeItem('test-msal-account'); }
}`;

export async function openOneDrive(
  page,
  previewURL,
  {
    remote = null,
    connected = false,
    failAuth = false,
    holdAuth = false,
    coreAccount = 'personal.test',
    exampleOnly = false,
    exampleGate = null,
  } = {},
) {
  const cloud = {
    remote,
    revision: 1,
    writes: 0,
    failWrites: 0,
    retrySeconds: 1,
    graphRequests: [],
    sdkLoads: 0,
    downloads: 0,
    readGate: null,
  };
  await page.addInitScript(
    ({ connected, failAuth, holdAuth, coreAccount, exampleOnly }) => {
      if (!window.testStorage.getItem('rs3-holdings')) {
        if (!exampleOnly) {
          window.testStorage.setItem(
            'rs3-holdings',
            JSON.stringify([
              {
                id: 995,
                name: 'Coins',
                category: 3,
                unit: 1,
                quantity: 10,
                automatic: false,
              },
            ]),
          );
          window.testStorage.setItem('rs3-flips', '[]');
        }
        if (connected) {
          window.testStorage.setItem(
            'rs3-onedrive-auth',
            JSON.stringify({ enabled: true, accountId: 'personal.test' }),
          );
          window.testStorage.setItem(
            'rs3-cloud-backup-onedrive',
            JSON.stringify({
              enabled: true,
              accountId: coreAccount,
              pending: null,
            }),
          );
          window.testStorage.setItem('test-msal-account', 'yes');
        }
        if (failAuth) window.testStorage.setItem('test-auth-fail', 'yes');
        if (holdAuth) window.testStorage.setItem('test-auth-hold', 'yes');
      }
      Object.defineProperty(navigator, 'onLine', {
        configurable: true,
        get: () => window.testStorage.getItem('test-offline') !== 'yes',
      });
      if ('FileSystemFileHandle' in window)
        window.showSaveFilePicker = async () =>
          (await navigator.storage.getDirectory()).getFileHandle(
            'desktop-backup.json',
            { create: true },
          );
    },
    { connected, failAuth, holdAuth, coreAccount, exampleOnly },
  );
  await page.route('https://**/*', async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    if (url.href.startsWith(origin)) {
      const relative = url.href.slice(origin.length);
      if (relative === 'example-portfolio.json' && exampleGate)
        await exampleGate;
      if (relative === 'vendor/msal-browser.js') {
        cloud.sdkLoads++;
        return route.fulfill({ contentType: 'text/javascript', body: sdk });
      }
      return route.fulfill({
        response: await route.fetch({ url: previewURL + '/' + relative }),
      });
    }
    if (url.hostname === 'my.microsoftpersonalcontent.com') {
      if (request.headers().authorization)
        throw Error('Bearer token leaked to download URL');
      cloud.downloads++;
      if (cloud.readGate) await cloud.readGate;
      return route.fulfill({
        contentType: 'application/json',
        body: cloud.remote ?? '',
      });
    }
    if (url.hostname === 'graph.microsoft.com') {
      cloud.graphRequests.push({
        method: request.method(),
        url: url.href,
        headers: request.headers(),
      });
      if (request.headers().authorization !== 'Bearer test-token')
        return route.fulfill({ status: 401 });
      if (request.method() === 'PUT') {
        if (cloud.failWrites > 0) {
          cloud.failWrites--;
          return route.fulfill({
            status: 503,
            headers: {
              'Retry-After': String(cloud.retrySeconds),
              'Access-Control-Expose-Headers': 'Retry-After',
            },
          });
        }
        const create =
          url.searchParams.get('@microsoft.graph.conflictBehavior') === 'fail';
        if (
          (create && cloud.remote !== null) ||
          (!create &&
            request.headers()['if-match'] !== '"v' + cloud.revision + '"')
        )
          return route.fulfill({ status: 412 });
        cloud.remote = request.postData();
        cloud.revision++;
        cloud.writes++;
        return route.fulfill({
          json: { id: 'backup', eTag: '"v' + cloud.revision + '"' },
        });
      }
      if (url.pathname.endsWith('/special/approot'))
        return route.fulfill({ json: { id: 'app-folder' } });
      if (cloud.remote === null) return route.fulfill({ status: 404 });
      return route.fulfill({
        json: {
          id: 'backup',
          eTag: '"v' + cloud.revision + '"',
          size: Buffer.byteLength(cloud.remote),
          '@microsoft.graph.downloadUrl': url.searchParams.has('$select')
            ? undefined
            : 'https://my.microsoftpersonalcontent.com/personal/backup.json',
        },
      });
    }
    if (url.href.includes('/latest'))
      return route.fulfill({ json: { data: {} } });
    return route.abort();
  });
  await page.goto(origin);
  return cloud;
}
