export function createReturnDetails(labels, title) {
  const list = document.createElement('dl');
  list.className = 'net-returns';
  list.title = title;
  for (const text of labels) {
    const cell = document.createElement('div'),
      label = document.createElement('dt'),
      value = document.createElement('dd');
    label.textContent = text;
    cell.append(label, value);
    list.append(cell);
  }
  return list;
}

export function updateReturnDetails(list, profit, roi, gp) {
  const values = [profit, roi];
  list.querySelectorAll('dd').forEach((cell, index) => {
    const value = values[index];
    cell.textContent =
      value === null
        ? 'Unavailable'
        : index === 0
          ? gp(value) + ' GP'
          : value.toLocaleString('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            }) + '%';
    cell.dataset.result = value > 0 ? 'gain' : value < 0 ? 'loss' : 'neutral';
  });
}
