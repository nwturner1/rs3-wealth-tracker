import test from 'node:test';
import assert from 'node:assert/strict';
import { createOneDriveProvider } from '../src/backup/onedrive/provider.js';

const graph = 'https://graph.microsoft.com/v1.0/me/drive';
const name = 'rs3-portfolio-backup.json';
const item = {
  id: 'file!1',
  eTag: '"v1"',
  size: 2,
  '@microsoft.graph.downloadUrl': 'https://files.1drv.com/temporary',
};
const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers });
test('request failures identify the operation without exposing response bodies or URLs', async () => {
  await assert.rejects(
    setup([json({ error: 'secret' }, 400)]).provider.read(),
    {
      code: 'remote_error',
      status: 400,
      operation: 'app folder',
    },
  );
  await assert.rejects(setup([new TypeError('secret URL')]).provider.read(), {
    code: 'transient',
    operation: 'app folder',
    reason: 'network',
  });
});
function setup(responses, options = {}) {
  const calls = [];
  const provider = createOneDriveProvider({
    getToken: async () => 'secret',
    fetch: async (url, init) => {
      calls.push({ url, ...init });
      assert.ok(responses.length, `Unexpected request ${url}`);
      const response = responses.shift();
      if (response instanceof Error) throw response;
      return response;
    },
    ...options,
  });
  return { provider, calls };
}

test('reads appfolder metadata and anonymous content with an opaque ETag version', async () => {
  const { provider, calls } = setup([
    json({ id: 'app' }),
    json(item),
    new Response('{}'),
    json(item),
  ]);
  assert.equal(provider.id, 'onedrive');
  assert.deepEqual(await provider.read(), {
    text: '{}',
    version: { id: item.id, eTag: item.eTag },
  });
  assert.equal(calls[0].url, `${graph}/special/approot`);
  assert.match(calls[1].url, /items\/app:\/rs3-portfolio-backup.json\?/);
  assert.equal(calls[0].headers.Authorization, 'Bearer secret');
  assert.equal(calls[2].headers.Authorization, undefined);
  assert.equal(calls[2].credentials, 'omit');
  assert.equal(calls[2].url, item['@microsoft.graph.downloadUrl']);
});
test('only missing backup metadata means absent; missing appfolder is an error', async () => {
  const { provider } = setup([json({ id: 'app' }), json({}, 404)]);
  assert.deepEqual(await provider.read(), { text: null, version: null });
  await assert.rejects(setup([json({}, 404)]).provider.read(), {
    code: 'remote_error',
  });
});
test('updates by ID with exact If-Match and returns new version', async () => {
  const { provider, calls } = setup([json({ id: 'file!1', eTag: '"v2"' })]);
  assert.deepEqual(
    await provider.write('{}', { version: { id: item.id, eTag: item.eTag } }),
    { version: { id: item.id, eTag: '"v2"' } },
  );
  assert.equal(calls[0].url, `${graph}/items/file!1/content`);
  assert.equal(calls[0].headers['If-Match'], '"v1"');
  assert.equal(calls[0].body, '{}');
});
test('creation explicitly fails if a concurrent client creates the target name', async () => {
  const { provider, calls } = setup([json({ id: 'app' }), json({}, 409)]);
  await assert.rejects(provider.write('{}', { version: null }), {
    code: 'conflict',
  });
  assert.equal(
    calls[1].url,
    `${graph}/items/app:/${name}:/content?@microsoft.graph.conflictBehavior=fail`,
  );
  assert.equal(calls[1].headers['If-None-Match'], '*');
  const success = setup([
    json({ id: 'app' }),
    json({ id: 'new', eTag: '"1"' }, 201),
  ]);
  assert.deepEqual(await success.provider.write('{}', { version: null }), {
    version: { id: 'new', eTag: '"1"' },
  });
});
for (const [status, code] of [
  [401, 'auth_required'],
  [403, 'auth_required'],
  [409, 'conflict'],
  [412, 'conflict'],
  [500, 'transient'],
  [429, 'transient'],
]) {
  test(`HTTP ${status} maps to ${code} without exposing service messages`, async () => {
    const { provider } = setup([
      json({ error: { message: 'secret' } }, status, { 'Retry-After': '7' }),
    ]);
    await assert.rejects(
      provider.write('{}', { version: { id: item.id, eTag: item.eTag } }),
      (error) => {
        assert.equal(error.code, code);
        assert.ok(!error.message.includes('secret'));
        if (code === 'transient') assert.equal(error.retryAfter, 7000);
        return true;
      },
    );
  });
}
test('rejects missing ETags and unsafe download URLs without downloading or writing', async () => {
  await assert.rejects(
    setup([
      json({ id: 'app' }),
      json({ ...item, eTag: undefined }),
    ]).provider.read(),
    { code: 'invalid_response' },
  );
  await assert.rejects(
    setup([
      json({ id: 'app' }),
      json({ ...item, '@microsoft.graph.downloadUrl': 'http://host/file' }),
    ]).provider.read(),
    { code: 'invalid_response' },
  );
  await assert.rejects(
    setup([]).provider.write('{}', { version: { id: item.id } }),
    { code: 'invalid_version' },
  );
  await assert.rejects(
    setup([json({ id: item.id })]).provider.write('{}', {
      version: { id: item.id, eTag: item.eTag },
    }),
    { code: 'invalid_response' },
  );
});
test('remote changes during download are a conflict rather than mismatched text and ETag', async () => {
  const { provider } = setup([
    json({ id: 'app' }),
    json(item),
    new Response('{}'),
    json({ ...item, eTag: '"v2"' }),
  ]);
  await assert.rejects(provider.read(), { code: 'conflict' });
});
test('network failures are retryable and download auth failures do not trigger account reconnect', async () => {
  await assert.rejects(setup([new TypeError('secret')]).provider.read(), {
    code: 'transient',
    retryAfter: 1000,
  });
  await assert.rejects(
    setup([json({ id: 'app' }), json(item), json({}, 403)]).provider.read(),
    { code: 'transient' },
  );
});
test('oversized incoming and outgoing backups are rejected', async () => {
  await assert.rejects(
    setup([]).provider.write('a'.repeat(10 * 1024 * 1024 + 1), {
      version: null,
    }),
    { code: 'too_large' },
  );
  await assert.rejects(
    setup([
      json({ id: 'app' }),
      json({ ...item, size: 10 * 1024 * 1024 + 1 }),
    ]).provider.read(),
    { code: 'too_large' },
  );
});
test('timeout aborts a hanging request', async () => {
  const provider = createOneDriveProvider({
    getToken: async () => 'token',
    timeoutMs: 5,
    fetch: async (url, { signal }) =>
      new Promise((resolve, reject) =>
        signal.addEventListener('abort', () => reject(signal.reason)),
      ),
  });
  await assert.rejects(provider.read(), {
    code: 'transient',
    retryAfter: 1000,
  });
});
test('stream size limit applies when server omits size headers', async () => {
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(10 * 1024 * 1024 + 1));
      controller.close();
    },
  });
  await assert.rejects(
    setup([
      json({ id: 'app' }),
      json(item),
      new Response(stream),
    ]).provider.read(),
    { code: 'too_large' },
  );
});
test('rejects wildcard versions and an update response for an unrelated file', async () => {
  await assert.rejects(
    setup([]).provider.write('{}', { version: { id: item.id, eTag: '*' } }),
    { code: 'invalid_version' },
  );
  await assert.rejects(
    setup([json({ id: 'different', eTag: '"v2"' })]).provider.write('{}', {
      version: { id: item.id, eTag: item.eTag },
    }),
    { code: 'invalid_response' },
  );
});
test('uses the HTTPS download URL supplied by authenticated Graph without a fixed hostname list', async () => {
  const supplied = {
    ...item,
    '@microsoft.graph.downloadUrl':
      'https://new-content.example/download?signed=temporary',
  };
  const { provider, calls } = setup([
    json({ id: 'app' }),
    json(supplied),
    new Response('{}'),
    json(supplied),
  ]);
  assert.equal((await provider.read()).text, '{}');
  assert.equal(calls[2].url, supplied['@microsoft.graph.downloadUrl']);
  assert.equal(calls[2].headers.Authorization, undefined);
  assert.equal(calls[2].credentials, 'omit');
  assert.equal(calls[2].referrerPolicy, 'no-referrer');
});

test('reads backups from the migrated personal OneDrive download host without credentials', async () => {
  const migrated = {
    ...item,
    '@microsoft.graph.downloadUrl':
      'https://my.microsoftpersonalcontent.com/personal/test/download?token=temporary',
  };
  const { provider, calls } = setup([
    json({ id: 'app' }),
    json(migrated),
    new Response('{}'),
    json(migrated),
  ]);
  assert.equal((await provider.read()).text, '{}');
  assert.equal(calls[2].headers.Authorization, undefined);
  assert.equal(calls[2].credentials, 'omit');
  assert.equal(calls[2].referrerPolicy, 'no-referrer');
});

test('rejects insecure or credential-bearing download URLs before sending a request', async () => {
  for (const url of [
    'http://content.example/secret',
    'https://user:secret@content.example/file',
    'https://content.example:8443/file',
    'not a URL',
  ]) {
    const { provider, calls } = setup([
      json({ id: 'app' }),
      json({ ...item, '@microsoft.graph.downloadUrl': url }),
    ]);
    await assert.rejects(provider.read(), {
      code: 'invalid_response',
      operation: 'backup download',
      reason: 'download_address',
    });
    assert.equal(calls.length, 2);
  }
});

test('missing path download URL is resolved through full file metadata by ID', async () => {
  const selected = { ...item, '@microsoft.graph.downloadUrl': undefined };
  const { provider, calls } = setup([
    json({ id: 'app' }),
    json(selected),
    json(item),
    new Response('{}'),
    json(item),
  ]);
  assert.deepEqual(await provider.read(), {
    text: '{}',
    version: { id: item.id, eTag: item.eTag },
  });
  assert.equal(calls[2].url, `${graph}/items/file!1`);
  assert.equal(calls[2].headers.Authorization, 'Bearer secret');
  assert.equal(calls[3].headers.Authorization, undefined);
});

test('a file changed during download URL resolution conflicts before downloading', async () => {
  for (const changed of [
    { ...item, eTag: '"changed"' },
    { ...item, id: 'other' },
  ]) {
    const { provider, calls } = setup([
      json({ id: 'app' }),
      json({ ...item, '@microsoft.graph.downloadUrl': undefined }),
      json(changed),
    ]);
    await assert.rejects(provider.read(), { code: 'conflict' });
    assert.equal(calls.length, 3);
  }
});

test('missing URL in both metadata responses has a distinct diagnostic and never downloads', async () => {
  const withoutUrl = { ...item, '@microsoft.graph.downloadUrl': undefined };
  const { provider, calls } = setup([
    json({ id: 'app' }),
    json(withoutUrl),
    json(withoutUrl),
  ]);
  await assert.rejects(provider.read(), {
    code: 'invalid_response',
    operation: 'backup download',
    reason: 'download_missing',
  });
  assert.equal(calls.length, 3);
});
test('missing item during conditional write is a conflict and no creation fallback occurs', async () => {
  const { provider, calls } = setup([json({}, 404)]);
  await assert.rejects(
    provider.write('{}', { version: { id: item.id, eTag: item.eTag } }),
    { code: 'conflict' },
  );
  assert.equal(calls.length, 1);
});
