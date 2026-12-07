const AUTH_KEY = 'rs3-onedrive-auth';
const REDIRECT_GUARD = 'rs3-onedrive-auth-redirect-attempt';
const SCOPES = ['Files.ReadWrite.AppFolder'];
const RECONNECT = 'Reconnect OneDrive to continue cloud backups.';

export function oneDriveSdkUrl(pageUrl) {
  return new URL('./vendor/msal-browser.js', pageUrl).href;
}

/** MSAL alone owns tokens, PKCE and OAuth response processing. */
export function createOneDriveAuth(options = {}) {
  const storage = options.storage ?? globalThis.localStorage;
  const session = options.session ?? globalThis.sessionStorage;
  const location = options.location ?? globalThis.location;
  const online =
    options.online ?? (() => globalThis.navigator?.onLine !== false);
  const isEditing = options.isEditing ?? (() => false);
  const onState = options.onState ?? (() => {});
  async function request(method, url, requestOptions = {}) {
    const abort = new AbortController();
    const timeout = setTimeout(
      () => abort.abort(),
      options.networkTimeoutMs ?? 12000,
    );
    try {
      const response = await (options.fetch ?? globalThis.fetch)(url, {
        method,
        headers: requestOptions.headers,
        ...(method === 'POST' ? { body: requestOptions.body } : {}),
        signal: abort.signal,
      });
      return {
        headers: Object.fromEntries(response.headers.entries()),
        body: await response.json(),
        status: response.status,
      };
    } finally {
      clearTimeout(timeout);
    }
  }
  const createClient =
    options.createClient ??
    (async (config) => {
      const { PublicClientApplication } = await import(
        oneDriveSdkUrl(globalThis.location.href)
      );
      return new PublicClientApplication(config);
    });
  let saved;
  try {
    saved = JSON.parse(storage?.getItem(AUTH_KEY) ?? 'null');
  } catch {}
  let enabled = saved?.enabled === true;
  let accountId =
    enabled && typeof saved?.accountId === 'string' ? saved.accountId : null;
  let clientPromise,
    client,
    startPromise,
    generation = 0;
  function state(status, message) {
    onState({ status, accountId, ...(message ? { message } : {}) });
  }
  function persist() {
    storage.setItem(AUTH_KEY, JSON.stringify({ enabled, accountId }));
  }
  function required() {
    return Object.assign(new Error(RECONNECT), { code: 'auth_required' });
  }
  function beforeRedirect() {
    try {
      options.beforeRedirect?.();
      return true;
    } catch {
      state('reconnect', RECONNECT);
      return false;
    }
  }
  function removeGuard() {
    try {
      session?.removeItem(REDIRECT_GUARD);
    } catch {}
  }
  function guardRedirect() {
    try {
      if (!session || session.getItem(REDIRECT_GUARD)) return false;
      session.setItem(REDIRECT_GUARD, 'attempted');
      return session.getItem(REDIRECT_GUARD) === 'attempted';
    } catch {
      return false;
    }
  }
  function getClient() {
    if (!clientPromise)
      clientPromise = (async () => {
        client = await createClient({
          auth: {
            clientId: '9cefd23f-3946-47aa-969f-da26aab56e1b',
            authority: 'https://login.microsoftonline.com/consumers',
            redirectUri:
              'https://nwturner1.github.io/rs3-wealth-tracker/redirect.html',
            navigateToLoginRequestUrl: true,
          },
          cache: { cacheLocation: 'localStorage' },
          system: {
            iframeBridgeTimeout: 10000,
            popupBridgeTimeout: 30000,
            networkClient: {
              sendGetRequestAsync: (url, requestOptions) =>
                request('GET', url, requestOptions),
              sendPostRequestAsync: (url, requestOptions) =>
                request('POST', url, requestOptions),
            },
          },
        });
        await client.initialize();
        return client;
      })();
    return clientPromise;
  }
  function boundAccount(msal) {
    return (
      msal
        .getAllAccounts()
        .find((account) => account.homeAccountId === accountId) ?? null
    );
  }
  function acceptAccount(msal, account) {
    if (
      !account?.homeAccountId ||
      (accountId && account.homeAccountId !== accountId)
    )
      throw required();
    accountId = account.homeAccountId;
    persist();
    msal.setActiveAccount(account);
  }
  async function silent(startup = false) {
    if (!enabled) {
      state('disconnected');
      return;
    }
    const epoch = generation;
    if (!online()) {
      state('offline', 'OneDrive backups will resume when online.');
      return;
    }
    let msal;
    try {
      msal = await getClient();
      if (epoch !== generation || !enabled) return;
      const account = boundAccount(msal);
      if (!account) throw required();
      const result = await msal.acquireTokenSilent({
        scopes: [...SCOPES],
        account,
      });
      if (epoch !== generation || !enabled) return;
      if (!result.accessToken) throw required();
      acceptAccount(msal, result.account);
      removeGuard();
      state('connected');
      return result.accessToken;
    } catch {
      if (epoch !== generation || !enabled) return;
      if (!online()) {
        state('offline', 'OneDrive backups will resume when online.');
        return;
      }
      if (startup && msal && accountId && !isEditing() && guardRedirect()) {
        // Keep the startup gate visible while a top-level, noninteractive SSO attempt leaves the page.
        state('restoring');
        try {
          await msal.loginRedirect({
            scopes: [...SCOPES],
            prompt: 'none',
            account: boundAccount(msal) ?? undefined,
            redirectStartPage: location.href,
            onRedirectNavigate: () => {
              if (epoch !== generation || !enabled) return false;
              if (isEditing() || !online()) {
                state(online() ? 'reconnect' : 'offline', RECONNECT);
                return false;
              }
              return beforeRedirect();
            },
          });
          return;
        } catch {}
        if (epoch !== generation || !enabled) return;
      }
      state('reconnect', RECONNECT);
    }
  }
  async function start() {
    if (!enabled) {
      state('disconnected');
      return;
    }
    if (!startPromise)
      startPromise = (async () => {
        const epoch = generation;
        state('restoring');
        try {
          const msal = await getClient();
          if (epoch !== generation || !enabled) return;
          // The dedicated MSAL bridge forwards success AND OAuth errors to this call.
          const response = await msal.handleRedirectPromise();
          if (epoch !== generation || !enabled) return;
          if (response) acceptAccount(msal, response.account);
        } catch {
          if (epoch === generation && enabled)
            state(online() ? 'reconnect' : 'offline', RECONNECT);
          return;
        }
        if (epoch === generation && enabled) await silent(true);
      })();
    return startPromise;
  }
  async function interactive() {
    const epoch = ++generation;
    enabled = true;
    persist(); // Opt-in survives the full-page redirect; never store a token here.
    removeGuard();
    if (!online()) {
      state('offline', 'Connect to the internet to connect OneDrive.');
      return;
    }
    state('restoring');
    try {
      const msal = await getClient();
      if (epoch !== generation || !enabled) return;
      // A failed manual callback must also be unable to trigger an automatic redirect loop.
      guardRedirect();
      await msal.loginRedirect({
        scopes: [...SCOPES],
        prompt: 'select_account',
        redirectStartPage: location.href,
        onRedirectNavigate: () =>
          epoch === generation && enabled && beforeRedirect(),
      });
    } catch {
      if (epoch === generation && enabled) state('reconnect', RECONNECT);
    }
  }
  return {
    start,
    resume: () => silent(false),
    connect: interactive,
    reconnect: interactive,
    async getToken() {
      if (!enabled) throw required();
      const token = await silent(false);
      if (!token) throw required();
      return token;
    },
    async disconnect() {
      ++generation;
      enabled = false;
      accountId = null;
      startPromise = undefined;
      try {
        storage?.removeItem(AUTH_KEY);
      } catch {}
      removeGuard();
      state('disconnected');
      // Local app-cache cleanup only: no logout redirect and no Microsoft global sign-out.
      if (clientPromise) {
        try {
          await (await clientPromise).clearCache();
        } catch {}
      }
    },
    getAccountId: () => accountId,
    isEnabled: () => enabled,
  };
}
