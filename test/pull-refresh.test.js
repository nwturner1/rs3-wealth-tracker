import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

// Run the app's gesture handlers with browser event inputs and a minimal DOM.
const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const handlers = app.slice(app.indexOf('let pullStart ='), app.indexOf('function checkForAppUpdate()'));
function setup() {
  const events = {}, classes = new Set(), styles = new Map(), indicator = { hidden: true };
  let calls = 0;
  const context = {
    $: () => indicator, busy: false, scrollY: 0,
    matchMedia: () => ({ matches: true }),
    refresh: async () => { calls++; },
    document: {
      addEventListener: (type, handler) => { events[type] = handler; },
      documentElement: {
        classList: { add: value => classes.add(value), remove: value => classes.delete(value) },
        style: { setProperty: (key, value) => styles.set(key, value), removeProperty: key => styles.delete(key) }
      }
    }
  };
  runInNewContext(handlers, context);
  const send = (type, x = 40, y = 80, options = {}) => events[type]({
    touches: type === 'touchend' || type === 'touchcancel' ? [] : [{ clientX: x, clientY: y }],
    target: { closest: () => null }, cancelable: true, preventDefault() {}, ...options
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

test('short, horizontal, cancelled, busy and scrolled gestures do not refresh', () => {
  for (const kind of ['short', 'horizontal', 'cancelled', 'busy', 'scrolled']) {
    const gesture = setup();
    if (kind === 'busy') gesture.context.busy = true;
    if (kind === 'scrolled') gesture.context.scrollY = 100;
    gesture.send('touchstart');
    gesture.send('touchmove', kind === 'horizontal' ? 150 : 40, kind === 'horizontal' ? 90 : kind === 'short' ? 110 : 200);
    if (kind === 'horizontal') gesture.send('touchmove', 150, 200);
    gesture.send(kind === 'cancelled' ? 'touchcancel' : 'touchend');
    assert.equal(gesture.calls(), 0, kind);
    assert.equal(gesture.styles.size, 0, kind);
  }
});
