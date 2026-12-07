export function autoScrollDrag(state, environment, now) {
  const {
    row,
    document,
    getComputedStyle,
    innerHeight,
    scrollY,
    window,
    move,
  } = environment;
  state.scrollFrame = null;
  if (!state.ghost || !state.lastPoint) return;
  const bounds = row.parentElement.getBoundingClientRect(),
    navigation = document.querySelector('.app-nav');
  const nav =
    navigation && getComputedStyle(navigation).position === 'fixed'
      ? navigation.getBoundingClientRect()
      : null;
  const bottom = nav?.height ? Math.min(innerHeight, nav.top) : innerHeight;
  const { clientX: x, clientY: y } = state.lastPoint;
  const direction = y < 64 ? -1 : y > bottom - 64 ? 1 : 0;
  if (
    !direction ||
    x < bounds.left ||
    x > bounds.right ||
    (direction < 0 ? bounds.top >= 12 : bounds.bottom <= bottom - 12)
  ) {
    state.lastScrollAt = 0;
    return;
  }
  if (
    direction < 0
      ? scrollY <= 0
      : scrollY >= document.documentElement.scrollHeight - innerHeight - 1
  ) {
    state.lastScrollAt = 0;
    return;
  }
  const elapsed = state.lastScrollAt
    ? Math.min(now - state.lastScrollAt, 32)
    : 16;
  state.lastScrollAt = now;
  window.scrollBy(0, direction * elapsed * 0.6);
  move(state.lastPoint);
}

export function createItemReorder({ reorderItems }) {
  function setupItemReorder(row, index, type, name) {
    row.dataset.orderIndex = index;
    row.tabIndex = 0;
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', name);
    let pointer = null,
      target = null,
      ghost = null,
      startX = 0,
      startY = 0,
      grabX = 0,
      grabY = 0;
    let siblings = [],
      layout = new Map(),
      projected = [];
    let holdTimer = null,
      touch = null,
      suppressClick = false;
    let scrollFrame = null,
      lastPoint = null,
      lastScrollAt = 0;
    function clear() {
      cancelAnimationFrame(scrollFrame);
      scrollFrame = null;
      lastPoint = null;
      lastScrollAt = 0;
      document.removeEventListener('pointermove', mouseMove);
      document.removeEventListener('pointerup', mouseUp);
      document.removeEventListener('pointercancel', mouseCancel);
      clearTimeout(holdTimer);
      holdTimer = null;
      touch = null;
      row.classList.remove('dragging', 'drop-target', 'reorder-pressed');
      siblings.forEach((item) => {
        item.style.transform = '';
      });
      ghost?.remove();
      pointer = null;
      target = null;
      ghost = null;
    }
    const start = (event) => {
      if (event.button !== 0 || !event.isPrimary) return;
      row.classList.add('reorder-pressed');
      const bounds = row.getBoundingClientRect();
      grabX = event.clientX - bounds.left;
      grabY = event.clientY - bounds.top;
      siblings = [...row.parentElement.children].filter((item) =>
        item.classList.contains('holding'),
      );
      projected = siblings;
      layout = new Map(
        siblings.map((item) => {
          const bounds = item.getBoundingClientRect();
          return [item, { top: bounds.top + scrollY, height: bounds.height }];
        }),
      );
      pointer = event.pointerId;
      startX = event.clientX;
      startY = event.clientY;
    };
    const scrollState = {
      get ghost() {
        return ghost;
      },
      get lastPoint() {
        return lastPoint;
      },
      get scrollFrame() {
        return scrollFrame;
      },
      set scrollFrame(value) {
        scrollFrame = value;
      },
      get lastScrollAt() {
        return lastScrollAt;
      },
      set lastScrollAt(value) {
        lastScrollAt = value;
      },
    };
    function autoScroll(now) {
      autoScrollDrag(
        scrollState,
        { row, document, getComputedStyle, innerHeight, scrollY, window, move },
        now,
      );
    }
    const move = (event) => {
      if (pointer !== event.pointerId) return;
      if (event.pointerType !== 'touch' && event.buttons === 0) {
        clear();
        return;
      }
      if (
        !ghost &&
        Math.hypot(event.clientX - startX, event.clientY - startY) < 6
      )
        return;
      if (!ghost) {
        if (event.pointerType !== 'touch') row.setPointerCapture(pointer);
        suppressClick = true;
        ghost = row.cloneNode(true);
        ghost.classList.remove('dragging', 'drop-target', 'reorder-pressed');
        ghost.classList.add('reorder-ghost');
        ghost.removeAttribute('id');
        ghost
          .querySelectorAll('[id]')
          .forEach((element) => element.removeAttribute('id'));
        ghost.querySelectorAll('input').forEach((input, i) => {
          const original = row.querySelectorAll('input')[i];
          input.value = original.value;
          input.checked = original.checked;
        });
        ghost.style.width =
          Math.min(row.getBoundingClientRect().width, innerWidth - 24) + 'px';
        ghost.inert = true;
        ghost.setAttribute('aria-hidden', 'true');
        document.body.append(ghost);
        row.classList.add('dragging');
      }
      lastPoint = {
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        buttons: event.buttons,
        clientX: event.clientX,
        clientY: event.clientY,
      };
      if (scrollFrame === null) scrollFrame = requestAnimationFrame(autoScroll);
      ghost.style.left =
        Math.max(
          12,
          Math.min(event.clientX - grabX, innerWidth - ghost.offsetWidth - 12),
        ) + 'px';
      ghost.style.top =
        Math.max(
          12,
          Math.min(
            event.clientY - grabY,
            innerHeight - ghost.offsetHeight - 12,
          ),
        ) + 'px';
      const bounds = row.parentElement.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right) {
        target = null;
        projected = siblings;
        row.classList.remove('drop-target');
        siblings.forEach((item) => {
          item.style.transform = '';
        });
        return;
      }
      const pointerY = event.clientY + scrollY;
      const others = siblings.filter((item) => item !== row);
      let slot = others.findIndex((item) => {
        const bounds = layout.get(item);
        return (
          pointerY <
          bounds.top + (bounds.top < layout.get(row).top ? bounds.height : 0)
        );
      });
      if (slot < 0) slot = others.length;
      projected = [...others];
      projected.splice(slot, 0, row);
      target = siblings[slot] === row ? null : siblings[slot];
      row.classList.toggle('drop-target', !!target);
      let top = layout.get(siblings[0]).top;
      projected.forEach((item) => {
        const original = layout.get(item);
        item.style.transform = `translateY(${top - original.top}px)`;
        top += original.height;
      });
    };
    const finish = (event) => {
      if (pointer !== event.pointerId) return;
      const to = target?.dataset.orderIndex,
        parent = row.parentElement;
      const positions = projected.map(
        (item) => item.getBoundingClientRect().top,
      );
      clear();
      if (to !== undefined && reorderItems(type, index, Number(to))) {
        const items = [...parent.children].filter((item) =>
          item.classList.contains('holding'),
        );
        items.forEach((item, i) => {
          const delta = positions[i] - item.getBoundingClientRect().top;
          item.style.transition = 'none';
          item.style.transform = `translateY(${delta}px)`;
        });
        parent.getBoundingClientRect();
        requestAnimationFrame(() =>
          items.forEach((item) => {
            item.style.transition = '';
            item.style.transform = '';
          }),
        );
      }
    };
    const editing = (target) =>
      target.closest(
        'input,textarea,select,button,summary,[contenteditable]',
      ) ||
      target
        .closest('label')
        ?.querySelector('input[type="checkbox"],input[type="radio"]');
    const mouseMove = (event) => {
      if (event.pointerType !== 'touch') move(event);
    };
    const mouseUp = (event) => {
      if (event.pointerType !== 'touch') finish(event);
    };
    const mouseCancel = (event) => {
      if (event.pointerType !== 'touch' && pointer === event.pointerId) clear();
    };
    row.onpointerdown = (event) => {
      if (event.pointerType === 'touch' || editing(event.target)) return;
      suppressClick = false;
      start(event);
      document.addEventListener('pointermove', mouseMove);
      document.addEventListener('pointerup', mouseUp);
      document.addEventListener('pointercancel', mouseCancel);
    };
    row.onpointercancel = row.onlostpointercapture = (event) => {
      if (event.pointerType !== 'touch') clear();
    };
    row.ondragstart = (event) => event.preventDefault();
    row.addEventListener(
      'click',
      (event) => {
        if (suppressClick) {
          event.preventDefault();
          event.stopPropagation();
          suppressClick = false;
        }
      },
      true,
    );
    row.addEventListener(
      'touchstart',
      (event) => {
        if (event.touches.length !== 1 || editing(event.target)) {
          clear();
          return;
        }
        suppressClick = false;
        const point = event.touches[0];
        touch = { id: point.identifier, x: point.clientX, y: point.clientY };
        holdTimer = setTimeout(() => {
          if (touch)
            start({
              pointerId: touch.id,
              clientX: touch.x,
              clientY: touch.y,
              pointerType: 'touch',
              button: 0,
              isPrimary: true,
            });
        }, 250);
      },
      { passive: true },
    );
    row.addEventListener(
      'touchmove',
      (event) => {
        if (!touch) return;
        if (event.touches.length !== 1) {
          clear();
          return;
        }
        const point = event.touches[0];
        if (pointer === null) {
          if (Math.hypot(point.clientX - touch.x, point.clientY - touch.y) > 8)
            clear();
          return;
        }
        if (!event.cancelable) {
          clear();
          return;
        }
        event.preventDefault();
        move({
          pointerId: touch.id,
          clientX: point.clientX,
          clientY: point.clientY,
          pointerType: 'touch',
        });
      },
      { passive: false },
    );
    row.addEventListener(
      'touchend',
      () => {
        if (touch && pointer !== null) finish({ pointerId: touch.id });
        else clear();
      },
      { passive: true },
    );
    row.addEventListener('touchcancel', clear, { passive: true });
    row.oncontextmenu = (event) => {
      if (touch || ghost) event.preventDefault();
    };
    row.onkeydown = (event) => {
      if (event.target !== row) return;
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      event.preventDefault();
      const sibling =
        event.key === 'ArrowUp'
          ? row.previousElementSibling
          : row.nextElementSibling;
      if (!sibling?.dataset.orderIndex) return;
      const parent = row.parentElement,
        to = Number(sibling.dataset.orderIndex);
      if (reorderItems(type, index, to))
        parent.querySelector(`[data-order-index="${to}"]`)?.focus();
    };
  }
  return { setupItemReorder };
}
