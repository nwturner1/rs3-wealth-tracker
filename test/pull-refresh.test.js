import assert from 'node:assert/strict';
import { installPullRefresh } from '../src/ui/components/pull-refresh.js';
import test from 'node:test';

function setup() {
  const events = {},
    classes = new Set(),
    styles = new Map(),
    indicator = { hidden: true };
  let calls = 0;
  const context = {
    $: () => indicator,
    busy: false,
    scrollY: 0,
    matchMedia: () => ({ matches: true }),
    refresh: async () => {
      calls++;
    },
    document: {
      addEventListener: (type, handler) => {
        events[type] = handler;
      },
      documentElement: {
        classList: {
          add: (value) => classes.add(value),
          remove: (value) => classes.delete(value),
          contains: (value) => classes.has(value),
        },
        style: {
          setProperty: (key, value) => styles.set(key, value),
          removeProperty: (key) => styles.delete(key),
        },
      },
    },
  };
  installPullRefresh({
    indicator,
    document: context.document,
    refresh: context.refresh,
    isBusy: () => context.busy,
    getScrollY: () => context.scrollY,
    isCoarse: () => context.matchMedia().matches,
  });
  const send = (type, x = 40, y = 80, options = {}) =>
    events[type]({
      touches:
        type === 'touchend' || type === 'touchcancel'
          ? []
          : [{ clientX: x, clientY: y }],
      target: { closest: () => null },
      cancelable: true,
      preventDefault() {},
      ...options,
    });
  return { send, classes, styles, context, indicator, calls: () => calls };
}

test('pull refresh tolerates small initial finger wobble and releases once', () => {
  const gesture = setup();
  gesture.send('touchstart');
  gesture.send('touchmove', 42, 78);
  gesture.send('touchmove', 43, 140);
  assert(gesture.classes.has('pulling'));
  gesture.send('touchmove', 45, 190);
  gesture.send('touchend');
  assert.equal(gesture.calls(), 1);
  assert.equal(gesture.styles.size, 0);
});

test('an established downward pull tolerates sideways movement', () => {
  const gesture = setup();
  gesture.send('touchstart');
  gesture.send('touchmove', 40, 100);
  gesture.send('touchmove', 70, 105);
  gesture.send('touchmove', 72, 190);
  gesture.send('touchend');
  assert.equal(gesture.calls(), 1);
});

test('open dialogs keep their touch scrolling and cancel any pending background pull', () => {
  for (const pending of [false, true]) {
    const gesture = setup();
    if (pending) {
      gesture.send('touchstart');
      gesture.send('touchmove', 40, 180);
    }
    gesture.classes.add('dialog-open');
    if (!pending) gesture.send('touchstart');
    let prevented = false;
    gesture.send('touchmove', 40, 200, {
      preventDefault() {
        prevented = true;
      },
    });
    gesture.send('touchend');
    assert.equal(prevented, false);
    assert.equal(gesture.calls(), 0);
    assert.equal(gesture.indicator.hidden, true);
    assert.equal(gesture.classes.has('pulling'), false);
  }
});

test('short, horizontal, cancelled, busy and scrolled gestures do not refresh', () => {
  for (const kind of ['short', 'horizontal', 'cancelled', 'busy', 'scrolled']) {
    const gesture = setup();
    if (kind === 'busy') gesture.context.busy = true;
    if (kind === 'scrolled') gesture.context.scrollY = 100;
    gesture.send('touchstart');
    gesture.send(
      'touchmove',
      kind === 'horizontal' ? 150 : 40,
      kind === 'horizontal' ? 90 : kind === 'short' ? 110 : 200,
    );
    if (kind === 'horizontal') gesture.send('touchmove', 150, 200);
    gesture.send(kind === 'cancelled' ? 'touchcancel' : 'touchend');
    assert.equal(gesture.calls(), 0, kind);
    assert.equal(gesture.styles.size, 0, kind);
  }
});
