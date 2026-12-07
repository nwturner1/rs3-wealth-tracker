import test from 'node:test';
import assert from 'node:assert/strict';
import { createCloudBackup } from '../src/backup/cloud-backup.js';

test('online failures report safe operation/status details instead of claiming no connection', async () => {
  const f = fixture();
  f.provider.read = async () => {
    throw Object.assign(Error('secret token'), {
      code: 'remote_error',
      status: 400,
      operation: 'app folder',
    });
  };
  const a = f.make();
  a.enable();
  a.attach('A');
  await a.sync();
  assert.match(a.getState().message, /app folder.*HTTP 400/);
  assert.doesNotMatch(a.getState().message, /secret|connection is available/);
  assert.equal(a.getState().pending, true);
  assert.equal(f.timers.size, 1);
});

test('validation failures retain their specific safe reason in backup status', async () => {
  const f = fixture();
  f.provider.read = async () => {
    throw Object.assign(Error('private URL'), {
      code: 'invalid_response',
      operation: 'backup download',
      reason: 'download_address',
    });
  };
  const a = f.make();
  a.enable();
  a.attach('A');
  await a.sync();
  assert.match(
    a.getState().message,
    /backup download failed \(unrecognized download address\)/,
  );
  assert.doesNotMatch(a.getState().message, /private/);
  assert.equal(a.getState().pending, true);
});

function fixture(storage = new Map()) {
  let local = '{"value":1}',
    connected = true,
    time = 100;
  let remote = { text: null, version: null },
    writes = [],
    timers = new Map(),
    next = 0;
  const disk = {
    getItem: (k) => storage.get(k) ?? null,
    setItem: (k, v) => storage.set(k, v),
  };
  const provider = {
    async read() {
      return { ...remote };
    },
    async write(text, { version }) {
      assert.deepEqual(version, remote.version);
      writes.push(text);
      remote = { text, version: { id: 'file', eTag: String(writes.length) } };
      return { version: remote.version };
    },
  };
  const options = {
    provider,
    storage: disk,
    serialize: () => local,
    validate: (text) => {
      const value = JSON.parse(text);
      if (!Number.isFinite(value.value)) throw Error('Invalid backup');
      return value;
    },
    restore: (text) => {
      local = text;
    },
    online: () => connected,
    now: () => time,
    setTimer: (fn, delay) => {
      const id = ++next;
      timers.set(id, { fn, delay });
      return id;
    },
    clearTimer: (id) => timers.delete(id),
  };
  return {
    options,
    storage,
    provider,
    writes,
    timers,
    make: () => createCloudBackup(options),
    setLocal: (text) => {
      local = text;
    },
    local: () => local,
    offline: () => {
      connected = false;
    },
    online: () => {
      connected = true;
    },
    remote: (value) => {
      remote = value;
    },
    tick: async () => {
      const tasks = [...timers.values()];
      timers.clear();
      for (const t of tasks) await t.fn();
    },
  };
}

test('enable durably captures pending before account attachment and reload uploads offline edits', async () => {
  const f = fixture();
  f.offline();
  const a = f.make();
  a.enable();
  a.attach('A');
  f.setLocal('{"value":2}');
  a.queue();
  await a.sync();
  assert.equal(f.writes.length, 0);
  const b = f.make();
  assert.equal(b.getState().pending, true);
  f.online();
  b.attach('A');
  await b.sync();
  assert.deepEqual(f.writes, ['{"value":2}']);
  assert.equal(b.getState().pending, false);
});

test('queue persists immediately and debounce uploads only the newest edit', async () => {
  const f = fixture();
  const a = f.make();
  a.enable();
  a.attach('A');
  f.setLocal('{"value":2}');
  a.queue();
  f.setLocal('{"value":3}');
  a.queue();
  assert.equal(f.timers.size, 1);
  assert.equal(f.writes.length, 0);
  assert.match([...f.storage.values()][0], /value/);
  await f.tick();
  assert.deepEqual(f.writes, ['{"value":3}']);
});

test('an edit during upload remains pending and serialized next upload uses it', async () => {
  const f = fixture();
  let release;
  const original = f.provider.write;
  f.provider.write = async (...args) => {
    await new Promise((resolve) => {
      release = resolve;
    });
    return original(...args);
  };
  const a = f.make();
  a.enable();
  a.attach('A');
  const running = a.sync();
  await new Promise(setImmediate);
  f.setLocal('{"value":2}');
  a.queue();
  release();
  await running;
  assert.equal(a.getState().pending, true);
  f.provider.write = original;
  await a.sync();
  assert.deepEqual(f.writes, ['{"value":1}', '{"value":2}']);
});

test('first connection never overwrites a different remote backup', async () => {
  const f = fixture();
  f.remote({ text: '{"value":9}', version: { id: 'x', eTag: '1' } });
  const a = f.make();
  a.enable();
  a.attach('A');
  await a.sync();
  assert.equal(a.getState().status, 'conflict');
  assert.equal(a.getState().pending, true);
  assert.equal(f.writes.length, 0);
});

test('a clean device automatically restores a changed backup even without a pending upload', async () => {
  const f = fixture();
  const a = f.make();
  a.enable();
  a.attach('A');
  await a.sync();
  f.remote({ text: '{"value":9}', version: { id: 'file', eTag: 'new' } });
  await a.sync();
  assert.equal(f.local(), '{"value":9}');
  assert.equal(a.getState().pending, false);
  assert.equal(a.getState().status, 'synced');
  assert.equal(f.writes.length, 1);
});

test('a derived-only queued update does not prevent automatic restore', async () => {
  const f = fixture();
  f.options.sameEdits = (a, b) =>
    a === null || b === null
      ? a === b
      : JSON.parse(a).value === JSON.parse(b).value;
  const a = f.make();
  a.enable();
  a.attach('A');
  await a.sync();
  f.setLocal('{"value":1,"quote":2}');
  a.queue();
  f.remote({ text: '{"value":9}', version: { id: 'file', eTag: 'new' } });
  await a.sync();
  assert.equal(f.local(), '{"value":9}');
  assert.equal(a.getState().pending, false);
});

test('an edit made while automatic restore finishes stays pending', async () => {
  const f = fixture();
  let release;
  f.options.restore = async (text) => {
    f.setLocal(text);
    await new Promise((resolve) => {
      release = resolve;
    });
    return text;
  };
  const a = f.make();
  a.enable();
  a.attach('A');
  await a.sync();
  f.remote({ text: '{"value":9}', version: { id: 'file', eTag: 'new' } });
  const running = a.sync();
  await new Promise(setImmediate);
  f.setLocal('{"value":10}');
  a.queue();
  release();
  await running;
  assert.equal(f.local(), '{"value":10}');
  assert.equal(a.getState().pending, true);
  await a.sync();
  assert.equal(a.getState().pending, false);
  assert.deepEqual(f.writes, ['{"value":1}', '{"value":10}']);
});

test('automatic restore recovers if its completed metadata fails to persist once', async () => {
  const f = fixture();
  let a,
    failCompletion = false;
  const write = f.options.storage.setItem;
  f.options.storage.setItem = (key, value) => {
    if (failCompletion && JSON.parse(value).pending === null) {
      failCompletion = false;
      throw Error('Temporary storage error');
    }
    write(key, value);
  };
  f.options.restore = (text) => {
    f.setLocal(JSON.stringify({ ...JSON.parse(text), normalized: true }));
    a.queue();
    failCompletion = true;
    return f.local();
  };
  a = f.make();
  a.enable();
  a.attach('A');
  await a.sync();
  f.remote({ text: '{"value":9}', version: { id: 'file', eTag: 'new' } });
  await a.sync();
  assert.equal(a.getState().status, 'error');
  assert.equal(a.getState().pending, true);
  await a.sync();
  assert.equal(a.getState().status, 'synced');
  assert.equal(a.getState().pending, false);
  assert.equal(JSON.parse(f.local()).value, 9);
});

test('an old durable pending backup is not discarded when the serializer temporarily returns null', async () => {
  const f = fixture();
  const a = f.make();
  a.enable();
  a.attach('A');
  f.setLocal(null);
  f.remote({ text: '{"value":9}', version: { id: 'file', eTag: 'new' } });
  await a.sync();
  assert.equal(a.getState().status, 'conflict');
  assert.equal(a.getState().pending, true);
});

test('an empty new device adopts an existing backup, while populated unsynced devices conflict', async () => {
  const f = fixture();
  f.setLocal(null);
  f.remote({ text: '{"value":9}', version: { id: 'file', eTag: 'new' } });
  const a = f.make();
  a.enable();
  a.attach('A');
  await a.sync();
  assert.equal(f.local(), '{"value":9}');
  assert.equal(f.writes.length, 0);
});

test('automatic restore defers during a draft and does not replace edits made during a remote read', async () => {
  const f = fixture();
  let editing = true;
  f.options.canAutoRestore = () => !editing;
  const a = f.make();
  a.enable();
  a.attach('A');
  await a.sync();
  f.remote({ text: '{"value":9}', version: { id: 'file', eTag: 'new' } });
  await a.sync();
  assert.equal(f.local(), '{"value":1}');
  assert.equal(a.getState().restoreDeferred, true);
  editing = false;
  let release;
  f.provider.read = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  const running = a.sync();
  await new Promise(setImmediate);
  f.setLocal('{"value":3}');
  a.queue();
  release({ text: '{"value":9}', version: { id: 'file', eTag: 'new' } });
  await running;
  assert.equal(f.local(), '{"value":3}');
  assert.equal(a.getState().status, 'conflict');
});

test('conditional conflict preserves pending and a missing previously synced file conflicts', async () => {
  const f = fixture();
  const a = f.make();
  a.enable();
  a.attach('A');
  await a.sync();
  f.setLocal('{"value":2}');
  a.queue();
  const original = f.provider.write;
  f.provider.write = async () => {
    throw Object.assign(Error('changed'), { code: 'conflict', status: 412 });
  };
  await a.sync();
  assert.equal(a.getState().status, 'conflict');
  assert.equal(a.getState().pending, true);
  f.provider.write = original;
  f.remote({ text: null, version: null });
  await a.sync();
  assert.equal(a.getState().status, 'conflict');
  assert.equal(f.writes.length, 1);
});

test('remote version changes conflict even when text stays equal to baseline', async () => {
  const f = fixture();
  const a = f.make();
  a.enable();
  a.attach('A');
  await a.sync();
  f.setLocal('{"value":2}');
  a.queue();
  f.remote({ text: '{"value":1}', version: { id: 'file', eTag: 'other' } });
  await a.sync();
  assert.equal(a.getState().status, 'conflict');
  assert.equal(f.writes.length, 1);
});

test('rate limit retains a durable retry and succeeds after retry timer', async () => {
  const f = fixture();
  const write = f.provider.write;
  let tries = 0;
  f.provider.write = async (...args) => {
    if (!tries++)
      throw Object.assign(Error('slow'), { status: 429, retryAfter: 7000 });
    return write(...args);
  };
  const a = f.make();
  a.enable();
  a.attach('A');
  await a.sync();
  assert.equal(a.getState().pending, true);
  assert.ok([...f.timers.values()].some((t) => t.delay >= 7000));
  await f.tick();
  assert.equal(a.getState().pending, false);
});

test('transient failure survives reload and explicit sync retries successfully', async () => {
  const f = fixture();
  const read = f.provider.read;
  f.provider.read = async () => {
    throw Error('network');
  };
  const a = f.make();
  a.enable();
  a.attach('A');
  await a.sync();
  assert.equal(a.getState().pending, true);
  f.provider.read = read;
  const b = f.make();
  b.attach('A');
  await b.sync();
  assert.equal(b.getState().pending, false);
});

test('account switching refuses pending belonging to another account', () => {
  const f = fixture();
  const a = f.make();
  a.enable();
  a.attach('A');
  assert.throws(() => a.attach('B'), { code: 'account_mismatch' });
  assert.equal(a.getState().accountId, 'A');
});

test('disconnect during remote read prevents upload and clears scheduled work', async () => {
  const f = fixture();
  let release;
  f.provider.read = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  const a = f.make();
  a.enable();
  a.attach('A');
  const running = a.sync();
  a.disconnect();
  release({ text: null, version: null });
  await running;
  assert.equal(f.writes.length, 0);
  assert.equal(f.timers.size, 0);
  assert.equal(a.getState().enabled, false);
});

test('disconnect during upload prevents its completion mutating a reconnected session', async () => {
  const f = fixture();
  let release;
  f.provider.write = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  const a = f.make();
  a.enable();
  a.attach('A');
  const running = a.sync();
  await new Promise(setImmediate);
  a.disconnect();
  a.enable();
  a.attach('A');
  release({ version: { id: 'old', eTag: 'old' } });
  await running;
  assert.equal(a.getState().pending, true);
  assert.equal(a.getState().lastSuccess, null);
});

test('invalid remote restore leaves local state and pending untouched', async () => {
  const f = fixture();
  f.remote({ text: '{"bad":true}', version: { id: 'x', eTag: '1' } });
  const a = f.make();
  a.enable();
  a.attach('A');
  await a.restoreRemote();
  assert.equal(f.local(), '{"value":1}');
  assert.equal(a.getState().pending, true);
  assert.equal(a.getState().status, 'error');
});

test('explicit restore establishes baseline allowing subsequent local changes', async () => {
  const f = fixture();
  f.remote({ text: '{"value":9}', version: { id: 'x', eTag: '1' } });
  const a = f.make();
  a.enable();
  a.attach('A');
  await a.restoreRemote();
  assert.equal(f.local(), '{"value":9}');
  assert.equal(a.getState().pending, false);
  f.setLocal('{"value":10}');
  a.queue();
  await a.sync();
  assert.deepEqual(f.writes, ['{"value":10}']);
});

test('invalid local payload never uploads', async () => {
  const f = fixture();
  f.setLocal('{"bad":true}');
  const a = f.make();
  a.enable();
  a.attach('A');
  await a.sync();
  assert.equal(f.writes.length, 0);
  assert.equal(a.getState().status, 'error');
});

test('reload requires current account confirmation before uploading a stored identity queue', async () => {
  const f = fixture();
  const a = f.make();
  a.enable();
  a.attach('A');
  const b = f.make();
  await b.sync();
  assert.equal(f.writes.length, 0);
  b.attach('A');
  await b.sync();
  assert.equal(f.writes.length, 1);
});

test('failure to persist successful upload never clears pending in memory', async () => {
  const f = fixture();
  const a = f.make();
  a.enable();
  a.attach('A');
  const write = f.provider.write;
  f.provider.write = async (...args) => {
    const result = await write(...args);
    f.options.storage.setItem = () => {
      throw Error('Storage full');
    };
    return result;
  };
  await a.sync();
  assert.equal(a.getState().pending, true);
  assert.equal(f.writes.length, 1);
});

test('restore keeps an edit made while asynchronous local restore finishes', async () => {
  const f = fixture();
  let release;
  f.options.restore = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  f.remote({ text: '{"value":9}', version: { id: 'x', eTag: '1' } });
  const a = f.make();
  a.enable();
  a.attach('A');
  const running = a.restoreRemote();
  await new Promise(setImmediate);
  f.setLocal('{"value":10}');
  a.queue();
  release();
  await running;
  assert.equal(a.getState().pending, true);
  await a.sync();
  assert.deepEqual(f.writes, ['{"value":10}']);
});

test('wrong account attachment blocks later edits from replacing the bound queue', async () => {
  const f = fixture();
  const a = f.make();
  a.enable();
  a.attach('A');
  assert.throws(() => a.attach('B'), { code: 'account_mismatch' });
  f.setLocal('{"value":7}');
  a.queue();
  await a.sync();
  assert.equal(f.writes.length, 0);
  a.attach('A');
  await a.sync();
  assert.deepEqual(f.writes, ['{"value":7}']);
});

test('failed serialization on correct account recovery cannot upload stale pending', async () => {
  const f = fixture();
  let fail = false;
  f.options.serialize = () => {
    if (fail) throw Error('serialize failed');
    return f.local();
  };
  const a = f.make();
  a.enable();
  a.attach('A');
  assert.throws(() => a.attach('B'), { code: 'account_mismatch' });
  f.setLocal('{"value":7}');
  fail = true;
  assert.throws(() => a.attach('A'), { code: 'local_persistence' });
  await a.sync();
  assert.equal(a.getState().status, 'error');
  assert.equal(a.getState().pending, true);
  assert.equal(f.writes.length, 0);
  fail = false;
  a.attach('A');
  await a.sync();
  assert.deepEqual(f.writes, ['{"value":7}']);
});

test('authentication required preserves pending and asks for reconnect without retrying', async () => {
  const f = fixture();
  f.provider.read = async () => {
    throw Object.assign(Error('login'), { code: 'auth_required' });
  };
  const a = f.make();
  a.enable();
  a.attach('A');
  await a.sync();
  assert.equal(a.getState().status, 'reconnect');
  assert.equal(a.getState().pending, true);
  assert.equal(f.timers.size, 0);
});

test('simultaneous sync requests share one read and one conditional write', async () => {
  const f = fixture();
  let release,
    reads = 0;
  f.provider.read = () => {
    reads++;
    return new Promise((resolve) => {
      release = resolve;
    });
  };
  const a = f.make();
  a.enable();
  a.attach('A');
  const first = a.sync(),
    second = a.sync();
  assert.equal(reads, 1);
  release({ text: null, version: null });
  await Promise.all([first, second]);
  assert.deepEqual(f.writes, ['{"value":1}']);
});

test('example-only null serialization enables cloud without creating a pending backup', async () => {
  const f = fixture();
  f.options.serialize = () => null;
  const a = f.make();
  a.enable();
  assert.notEqual(a.getState().status, 'error');
  a.attach('A');
  await a.sync();
  assert.equal(a.getState().enabled, true);
  assert.equal(a.getState().pending, false);
  assert.equal(f.writes.length, 0);
  assert.notEqual(a.getState().status, 'error');
});

test('null serialization never replaces an existing durable pending backup', async () => {
  const f = fixture();
  const a = f.make();
  a.enable();
  a.attach('A');
  f.options.serialize = () => null;
  // A new instance sees the new serializer and the persisted original payload.
  const b = f.make();
  b.attach('A');
  b.queue();
  assert.notEqual(b.getState().status, 'error');
  await b.sync();
  assert.deepEqual(f.writes, ['{"value":1}']);
});

test('a committed upload with a lost response recovers by adopting exact pending remote text', async () => {
  const f = fixture();
  const a = f.make();
  a.enable();
  a.attach('A');
  await a.sync();
  f.setLocal('{"value":2}');
  a.queue();
  const write = f.provider.write;
  f.provider.write = async (...args) => {
    await write(...args);
    throw Error('Response lost');
  };
  await a.sync();
  assert.equal(a.getState().pending, true);
  const b = f.make();
  b.attach('A');
  await b.sync();
  assert.equal(b.getState().pending, false);
  assert.equal(b.getState().status, 'synced');
  assert.deepEqual(f.writes, ['{"value":1}', '{"value":2}']);
});

test('a lost upload response followed by a newer edit recovers the durable attempted payload after reload', async () => {
  const f = fixture();
  const a = f.make();
  a.enable();
  a.attach('A');
  await a.sync();
  f.setLocal('{"value":2}');
  a.queue();
  const write = f.provider.write;
  let fail = true;
  f.provider.write = async (...args) => {
    const result = await write(...args);
    if (fail) {
      fail = false;
      f.setLocal('{"value":3}');
      a.queue();
      throw Error('Response lost');
    }
    return result;
  };
  await a.sync();
  const b = f.make();
  b.attach('A');
  await b.sync();
  assert.equal(b.getState().pending, false);
  assert.equal(b.getState().status, 'synced');
  assert.deepEqual(f.writes, ['{"value":1}', '{"value":2}', '{"value":3}']);
});

test('recovering an uncertain upload establishes its baseline before a newer upload can fail', async () => {
  const f = fixture();
  const a = f.make();
  a.enable();
  a.attach('A');
  await a.sync();
  f.setLocal('{"value":2}');
  a.queue();
  const write = f.provider.write;
  f.provider.write = async (...args) => {
    await write(...args);
    throw Error('Response lost');
  };
  await a.sync();
  f.setLocal('{"value":3}');
  a.queue();
  f.provider.write = async () => {
    throw Error('Network unavailable');
  };
  await a.sync();
  f.provider.write = write;
  const b = f.make();
  b.attach('A');
  await b.sync();
  assert.equal(b.getState().pending, false);
  assert.deepEqual(f.writes, ['{"value":1}', '{"value":2}', '{"value":3}']);
});
