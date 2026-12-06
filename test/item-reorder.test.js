import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const start = app.indexOf('  function autoScroll(');
const handler = app.slice(start, app.indexOf('  const move = event =>', start));
function setup({ x = 100, y = 780, navTop = 800, navPosition = 'fixed', bounds = { left: 20, right: 600, top: -500, bottom: 2000 }, blocked = false } = {}) {
  let moves = 0;
  const context = {
    ghost: {}, lastPoint: { clientX: x, clientY: y }, scrollFrame: 1, lastScrollAt: 0,
    scrollY: 600, innerHeight: 800,
    getComputedStyle: () => ({ position: navPosition }),
    row: { parentElement: { getBoundingClientRect: () => bounds } },
    document: { documentElement: { scrollHeight: blocked ? 1400 : 4000 }, querySelector: () => ({ getBoundingClientRect: () => ({ top: navTop, height: 800 - navTop }) }) },
    window: { scrollBy: (_, amount) => { if (!blocked) context.scrollY += amount; } },
    move: point => { assert.equal(point, context.lastPoint); moves++; }
  };
  runInNewContext(handler, context);
  return { context, tick: time => context.autoScroll(time), moves: () => moves };
}

test('dragging near either screen edge scrolls and updates the drop preview without more pointer events', () => {
  for (const y of [20, 780]) {
    const drag = setup({ y });
    drag.tick(100);
    drag.tick(116);
    assert(y < 64 ? drag.context.scrollY < 600 : drag.context.scrollY > 600);
    assert.equal(drag.moves(), 2);
  }
});

test('static desktop navigation does not shrink the drag-scroll viewport', () => {
  const drag = setup({ y: 400, navTop: 80, navPosition: 'static' });
  drag.tick(100);
  assert.equal(drag.moves(), 0);
  assert.equal(drag.context.scrollY, 600);
});

test('drag scrolling uses the visible area above the mobile navigation', () => {
  const desktop = setup({ y: 700 });
  desktop.tick(100);
  assert.equal(desktop.moves(), 0);
  const mobile = setup({ y: 700, navTop: 740 });
  mobile.tick(100);
  assert(mobile.context.scrollY > 600);
});

test('drag scrolling keeps updating when the browser applies a scroll on a later frame', () => {
  const drag = setup();
  drag.context.window.scrollBy = () => {};
  drag.tick(100);
  assert.equal(drag.context.scrollY, 600);
  assert.equal(drag.moves(), 1);
});

test('drag scrolling stops away from edges, outside the list, at list ends, or after cleanup', () => {
  const cases = [
    setup({ y: 400 }), setup({ x: 700 }),
    setup({ y: 20, bounds: { left: 20, right: 600, top: 12, bottom: 2000 } }),
    setup({ bounds: { left: 20, right: 600, top: -500, bottom: 780 } }),
    setup({ blocked: true }), setup()
  ];
  cases.at(-1).context.ghost = null;
  for (const drag of cases) {
    drag.tick(100);
    assert.equal(drag.context.scrollY, 600);
    assert.equal(drag.moves(), 0);
    assert.equal(drag.context.scrollFrame, null);
  }
});
