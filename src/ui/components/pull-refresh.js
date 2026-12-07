export function installPullRefresh({
  indicator,
  refresh,
  isBusy,
  getScrollY = () => scrollY,
  isCoarse = () => matchMedia('(pointer:coarse)').matches,
  document = globalThis.document,
}) {
  let pullStart = null,
    pullDistance = 0;
  const pullRefresh = indicator;
  function settlePull() {
    document.documentElement.classList.remove('pulling');
    document.documentElement.style.removeProperty('--pull-offset');
  }
  function cancelPull() {
    pullStart = null;
    pullDistance = 0;
    pullRefresh.hidden = true;
    settlePull();
  }
  document.addEventListener(
    'touchstart',
    (event) => {
      if (document.documentElement.classList.contains('dialog-open')) {
        cancelPull();
        return;
      }
      if (event.touches.length !== 1) {
        cancelPull();
        return;
      }
      if (
        isBusy() ||
        getScrollY() > 0 ||
        !isCoarse() ||
        event.target.closest(
          'input,textarea,select,[contenteditable="true"],.overflow-options',
        )
      ) {
        cancelPull();
        return;
      }
      pullStart = { x: event.touches[0].clientX, y: event.touches[0].clientY };
      pullDistance = 0;
    },
    { passive: true },
  );
  document.addEventListener(
    'touchmove',
    (event) => {
      if (document.documentElement.classList.contains('dialog-open')) {
        cancelPull();
        return;
      }
      if (!pullStart) return;
      if (event.defaultPrevented) {
        cancelPull();
        return;
      }
      if (event.touches.length !== 1 || getScrollY() > 0 || !event.cancelable) {
        cancelPull();
        return;
      }
      const dx = Math.abs(event.touches[0].clientX - pullStart.x),
        dy = event.touches[0].clientY - pullStart.y;
      if (!pullDistance && Math.hypot(dx, dy) < 10) return;
      if (dy < 0 || (!pullDistance && dx > dy)) {
        cancelPull();
        return;
      }
      if (dy < 10) return;
      event.preventDefault();
      pullDistance = dy;
      document.documentElement.classList.add('pulling');
      document.documentElement.style.setProperty(
        '--pull-offset',
        Math.min(dy * 0.5, 120) + 'px',
      );
      pullRefresh.textContent =
        dy >= 72 ? 'Release to refresh' : 'Pull down to refresh';
      pullRefresh.hidden = false;
    },
    { passive: false },
  );
  document.addEventListener(
    'touchend',
    () => {
      if (document.documentElement.classList.contains('dialog-open')) {
        cancelPull();
        return;
      }
      const refreshNow = pullStart && pullDistance >= 72;
      pullStart = null;
      pullDistance = 0;
      settlePull();
      if (!refreshNow) {
        pullRefresh.hidden = true;
        return;
      }
      pullRefresh.textContent = 'Refreshing…';
      refresh().finally(() => {
        pullRefresh.hidden = true;
      });
    },
    { passive: true },
  );
  document.addEventListener('touchcancel', cancelPull, { passive: true });
  return { cancelPull };
}
