import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareAppUpdate } from '../src/application/app-updates.js';

class Worker extends EventTarget {
  constructor(state) {
    super();
    this.state = state;
  }
  transition(state) {
    this.state = state;
    this.dispatchEvent(new Event('statechange'));
  }
}

for (const slot of ['installing', 'waiting']) {
  test(`Update app waits for the ${slot} worker to activate before allowing reload`, async () => {
    const worker = new Worker(
      slot === 'installing' ? 'installing' : 'installed',
    );
    let complete = false,
      updates = 0;
    const pending = prepareAppUpdate({
      [slot]: worker,
      async update() {
        updates++;
      },
    }).then(() => {
      complete = true;
    });
    await Promise.resolve();
    worker.transition('activating');
    await Promise.resolve();
    assert.equal(complete, false);
    worker.transition('activated');
    await pending;
    assert.equal(complete, true);
    assert.equal(updates, 1);
  });
}

test('Update app rejects an installation that becomes redundant', async () => {
  const worker = new Worker('installing');
  const pending = prepareAppUpdate({ installing: worker, async update() {} });
  await Promise.resolve();
  worker.transition('redundant');
  await assert.rejects(pending, /installation failed/);
});

test('Update app rejects an already failed installation and an update check failure', async () => {
  await assert.rejects(
    prepareAppUpdate({
      installing: new Worker('redundant'),
      async update() {},
    }),
    /installation failed/,
  );
  await assert.rejects(
    prepareAppUpdate({
      async update() {
        throw Error('Network unavailable');
      },
    }),
    /Network unavailable/,
  );
});

test('Update app can reload when the worker is already activated or no new worker exists', async () => {
  await prepareAppUpdate({
    installing: new Worker('activated'),
    async update() {},
  });
  await prepareAppUpdate({ async update() {} });
  await prepareAppUpdate(undefined);
});
