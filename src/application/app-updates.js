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
