import test from 'node:test';
import assert from 'node:assert/strict';
import { closeMenuBeforeAction } from '../src/ui/components/item-rows.js';

test('overflow menu closes before the selected action runs', () => {
  const events = [];
  const menu = {
    set open(value) {
      events.push(value ? 'open' : 'close');
    },
  };
  const trigger = {
    focus() {
      events.push('focus');
    },
  };
  let runFrame;

  closeMenuBeforeAction(
    menu,
    trigger,
    () => events.push('action'),
    (callback) => {
      runFrame = callback;
    },
  );

  assert.deepEqual(events, ['close', 'focus']);
  runFrame();
  assert.deepEqual(events, ['close', 'focus', 'action']);
});

test('overflow menu actions still run when animation frames are unavailable', () => {
  const events = [];
  const menu = {
    set open(value) {
      events.push(value ? 'open' : 'close');
    },
  };
  const trigger = {
    focus() {
      events.push('focus');
    },
  };

  closeMenuBeforeAction(menu, trigger, () => events.push('action'));

  assert.deepEqual(events, ['close', 'focus', 'action']);
});
