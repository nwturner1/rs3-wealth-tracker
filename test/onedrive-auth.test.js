import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createOneDriveAuth,
  oneDriveSdkUrl,
} from '../src/backup/onedrive/auth.js';

test('the SDK URL stays inside the deployed application subdirectory', () => {
  for (const page of [
    'https://nwturner1.github.io/rs3-wealth-tracker/',
    'https://nwturner1.github.io/rs3-wealth-tracker/index.html?game=osrs',
  ]) {
    assert.equal(
      oneDriveSdkUrl(page),
      'https://nwturner1.github.io/rs3-wealth-tracker/vendor/msal-browser.js',
    );
  }
  assert.equal(
    oneDriveSdkUrl('http://127.0.0.1:8765/'),
    'http://127.0.0.1:8765/vendor/msal-browser.js',
  );
});

const account = {
  homeAccountId: 'personal.123',
  username: 'owner@example.com',
  tenantId: 'consumers',
};
function memory(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
}
function fixture({
  enabled = true,
  bound = account.homeAccountId,
  ...options
} = {}) {
  const storage =
    options.storage ??
    memory(
      enabled
        ? { 'rs3-onedrive-auth': JSON.stringify({ enabled, accountId: bound }) }
        : {},
    );
  const session = options.session ?? memory();
  const states = [],
    redirects = [],
    clears = [];
  let config;
  const client = {
    initialize: async () => {},
    handleRedirectPromise: async () => null,
    getAllAccounts: () => [account],
    setActiveAccount: () => {},
    acquireTokenSilent: async () => ({ account, accessToken: 'secret-token' }),
    loginRedirect: async (request) => {
      redirects.push(request);
    },
    clearCache: async (request) => {
      clears.push(request);
    },
    ...options.client,
  };
  const auth = createOneDriveAuth({
    storage,
    session,
    online: () => true,
    location: {
      href: 'https://nwturner1.github.io/rs3-wealth-tracker/?game=osrs#history',
    },
    onState: (state) => states.push(state),
    createClient: async (value) => {
      config = value;
      return client;
    },
    ...options,
    client: undefined,
  });
  return {
    auth,
    storage,
    session,
    states,
    redirects,
    clears,
    client,
    config: () => config,
  };
}
const denied = () => {
  throw Object.assign(new Error('interaction needed'), {
    errorCode: 'interaction_required',
  });
};

test('opted out startup never initializes Microsoft or obtains a token', async () => {
  let initialized = false;
  const f = fixture({
    enabled: false,
    createClient: () => {
      initialized = true;
      throw new Error('unexpected');
    },
  });
  await f.auth.start();
  assert.equal(initialized, false);
  assert.equal(f.states.at(-1).status, 'disconnected');
  await assert.rejects(f.auth.getToken(), { code: 'auth_required' });
});
test('restores only the bound account and keeps access tokens out of application storage/state', async () => {
  const f = fixture();
  await f.auth.start();
  assert.equal(f.states[0].status, 'checking');
  assert.equal(
    f.states.some((state) => state.status === 'restoring'),
    false,
  );
  assert.equal(f.states.at(-1).status, 'connected');
  assert.equal(await f.auth.getToken(), 'secret-token');
  assert.equal(f.auth.getAccountId(), 'personal.123');
  assert.equal(JSON.stringify(f.states).includes('secret-token'), false);
  assert.equal(
    f.storage.getItem('rs3-onedrive-auth').includes('secret-token'),
    false,
  );
  assert.equal(
    f.config().auth.clientId,
    '9cefd23f-3946-47aa-969f-da26aab56e1b',
  );
  assert.equal(
    f.config().auth.authority,
    'https://login.microsoftonline.com/consumers',
  );
  assert.equal(
    f.config().auth.redirectUri,
    'https://nwturner1.github.io/rs3-wealth-tracker/redirect.html',
  );
});
test('startup prompt:none fallback is guarded across failed redirect callback and reload', async () => {
  const f = fixture({ client: { acquireTokenSilent: denied } });
  await f.auth.start();
  assert.equal(f.redirects.length, 1);
  assert.equal(f.redirects[0].prompt, 'none');
  assert.equal(
    f.redirects[0].redirectStartPage,
    'https://nwturner1.github.io/rs3-wealth-tracker/?game=osrs#history',
  );
  assert.equal(f.states.at(-1).status, 'restoring');
  const after = fixture({
    storage: f.storage,
    session: f.session,
    client: { handleRedirectPromise: denied, acquireTokenSilent: denied },
  });
  await after.auth.start();
  await after.auth.resume();
  assert.equal(after.redirects.length, 0);
  assert.equal(after.states.at(-1).status, 'reconnect');
});
test('editing, offline, foreground, unbound opt-in and unavailable guard storage prevent automatic redirects', async () => {
  for (const options of [
    { isEditing: () => true },
    { online: () => false },
    { bound: null },
    {
      session: {
        getItem() {
          throw Error('blocked');
        },
        setItem() {
          throw Error('blocked');
        },
      },
    },
  ]) {
    const f = fixture({ ...options, client: { acquireTokenSilent: denied } });
    await f.auth.start();
    await f.auth.resume();
    assert.equal(f.redirects.length, 0);
  }
  const f = fixture();
  await f.auth.start();
  f.client.acquireTokenSilent = denied;
  await f.auth.resume();
  await assert.rejects(f.auth.getToken(), { code: 'auth_required' });
  assert.equal(f.redirects.length, 0);
});
test('manual connect persists opt-in before redirect and reconnect is explicitly interactive', async () => {
  const f = fixture({ enabled: false });
  await f.auth.connect();
  assert.equal(f.auth.isEnabled(), true);
  assert.equal(
    JSON.parse(f.storage.getItem('rs3-onedrive-auth')).enabled,
    true,
  );
  assert.deepEqual(f.redirects[0].scopes, ['Files.ReadWrite.AppFolder']);
  assert.equal(f.redirects[0].prompt, 'select_account');
  await f.auth.reconnect();
  assert.equal(f.redirects.length, 2);
  assert.notEqual(f.redirects[1].prompt, 'none');
});
test('redirect callback cannot replace an existing account binding', async () => {
  const f = fixture({
    client: {
      handleRedirectPromise: async () => ({
        account: { ...account, homeAccountId: 'other.456' },
      }),
    },
  });
  await f.auth.start();
  assert.equal(f.auth.getAccountId(), 'personal.123');
  assert.equal(f.states.at(-1).status, 'reconnect');
  assert.equal(f.redirects.length, 0);
});
test('missing bound account never silently selects another cached account', async () => {
  const f = fixture({
    client: {
      getAllAccounts: () => [{ ...account, homeAccountId: 'other.456' }],
    },
  });
  await f.auth.resume();
  assert.equal(f.states.at(-1).status, 'reconnect');
});
test('disconnect clears only this app cache without server logout and invalidates late silent results', async () => {
  const f = fixture();
  await f.auth.start();
  let finish;
  f.client.acquireTokenSilent = () =>
    new Promise((resolve) => {
      finish = resolve;
    });
  const pending = f.auth.resume();
  await Promise.resolve();
  await Promise.resolve();
  await f.auth.disconnect();
  finish({ account, accessToken: 'late-secret' });
  await pending;
  assert.equal(f.auth.isEnabled(), false);
  assert.equal(f.auth.getAccountId(), null);
  assert.equal(f.states.at(-1).status, 'disconnected');
  assert.equal(f.clears.length, 1);
});

test('Microsoft discovery and token HTTP requests have an abort deadline', async () => {
  let request;
  const f = fixture({
    networkTimeoutMs: 5,
    fetch: async (_url, options) => {
      request = options;
      return new Promise((_resolve, reject) =>
        options.signal.addEventListener('abort', () =>
          reject(new DOMException('Timed out', 'AbortError')),
        ),
      );
    },
  });
  await f.auth.start();
  await assert.rejects(
    f
      .config()
      .system.networkClient.sendPostRequestAsync(
        'https://login.microsoftonline.com/token',
        {
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: 'scope=test',
        },
      ),
    { name: 'AbortError' },
  );
  assert.equal(request.signal.aborted, true);
  assert.equal(request.method, 'POST');
  assert.equal(request.body, 'scope=test');
});

test('automatic redirect checks editing again when MSAL is ready to navigate', async () => {
  let editing = false;
  const f = fixture({
    isEditing: () => editing,
    client: { acquireTokenSilent: denied },
  });
  await f.auth.start();
  editing = true;
  assert.equal(
    f.redirects[0].onRedirectNavigate(
      'https://login.microsoftonline.com/authorize',
    ),
    false,
  );
  assert.equal(f.states.at(-1).status, 'reconnect');
});

test('first successful callback binds the chosen account and resumes silently', async () => {
  const f = fixture({
    bound: null,
    client: {
      handleRedirectPromise: async () => ({
        account,
        accessToken: 'callback-token',
      }),
    },
  });
  await f.auth.start();
  assert.equal(f.auth.getAccountId(), 'personal.123');
  assert.equal(f.states.at(-1).status, 'connected');
  assert.equal(f.redirects.length, 0);
});

test('explicit redirect cannot navigate after a disconnect while authorization is being prepared', async () => {
  const f = fixture({ enabled: false });
  await f.auth.connect();
  await f.auth.disconnect();
  assert.equal(
    f.redirects[0].onRedirectNavigate(
      'https://login.microsoftonline.com/authorize',
    ),
    false,
  );
  assert.equal(f.states.at(-1).status, 'disconnected');
});

test('captures view immediately before allowed automatic and manual navigation only', async () => {
  const captured = [];
  let editing = false;
  const automatic = fixture({
    beforeRedirect: () => captured.push('automatic'),
    isEditing: () => editing,
    client: { acquireTokenSilent: denied },
  });
  await automatic.auth.start();
  assert.deepEqual(captured, []);
  editing = true;
  assert.equal(automatic.redirects[0].onRedirectNavigate(), false);
  assert.deepEqual(captured, []);
  editing = false;
  assert.equal(automatic.redirects[0].onRedirectNavigate(), true);
  assert.deepEqual(captured, ['automatic']);
  const manual = fixture({
    enabled: false,
    beforeRedirect: () => captured.push('manual'),
  });
  await manual.auth.connect();
  assert.deepEqual(captured, ['automatic']);
  assert.equal(manual.redirects[0].onRedirectNavigate(), true);
  assert.deepEqual(captured, ['automatic', 'manual']);
  await manual.auth.disconnect();
  assert.equal(manual.redirects[0].onRedirectNavigate(), false);
  assert.deepEqual(captured, ['automatic', 'manual']);
});

test('failed view preservation prevents automatic and manual navigation and exposes reconnect state', async () => {
  for (const automatic of [true, false]) {
    const f = fixture({
      enabled: automatic,
      beforeRedirect: () => {
        throw new Error('storage blocked');
      },
      client: { acquireTokenSilent: denied },
    });
    await (automatic ? f.auth.start() : f.auth.connect());
    assert.equal(f.redirects[0].onRedirectNavigate(), false);
    assert.equal(f.states.at(-1).status, 'reconnect');
  }
});
