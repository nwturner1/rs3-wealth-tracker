export async function prepareAppUpdate(registration) {
  await registration?.update();
  const worker = registration?.installing || registration?.waiting;
  if (!worker || worker.state === 'activated') return;
  await new Promise((resolve, reject) => {
    const changed = () => {
      if (worker.state !== 'activated' && worker.state !== 'redundant') return;
      worker.removeEventListener('statechange', changed);
      worker.state === 'activated'
        ? resolve()
        : reject(Error('App update installation failed'));
    };
    worker.addEventListener('statechange', changed);
    changed();
  });
}

export function createAppUpdatePreparer() {
  let preparation = null;
  return (registration) => {
    if (preparation) return preparation;
    const pending = prepareAppUpdate(registration);
    preparation = pending;
    pending.catch(() => {
      if (preparation === pending) preparation = null;
    });
    return pending;
  };
}
