// Translate view events into portfolio actions; keep all DOM/status work here.
export function createPortfolioHandlers({
  actions,
  $,
  gp,
  status,
  changed,
  renderEditor,
  renderFlips,
  searchItems,
  showHoldingGroup,
}) {
  function addItem(item, invested, buyPrice = null, details = {}) {
    try {
      actions.addItem(item, invested, buyPrice, details);
      changed();
      renderEditor();
      if ($('holdingFilter')?.value !== 'all')
        showHoldingGroup(invested ? 'invested' : 'owned');
      searchItems('holdings');
      status(item.name + ' added to ' + (invested ? 'Invested' : 'Owned'));
      return true;
    } catch (error) {
      status(error.message);
    }
  }
  function moveHolding(index) {
    try {
      const { item, destination } = actions.moveHolding(index);
      changed();
      renderEditor();
      searchItems('holdings');
      status(item.name + ' moved to ' + destination);
    } catch (error) {
      status(error.message);
    }
  }
  function removeItem(index) {
    try {
      const item = actions.removeItem(index);
      changed();
      renderEditor();
      searchItems('holdings');
      $('undoRemove').hidden = false;
      status(item.name + ' removed');
    } catch (error) {
      status(error.message);
    }
  }
  function sellHolding(index, quantity = null, input = null, channel = 'ge') {
    try {
      const result = actions.sellHolding(index, quantity, input, channel);
      if (!result) return;
      changed();
      renderEditor();
      searchItems('holdings');
      $('undoRemove').hidden = false;
      const { holding, amount, tax, costAmount } = result;
      const profit =
        costAmount === null
          ? ''
          : ` · ${gp(Math.abs(amount - costAmount))} GP ${amount >= costAmount ? 'profit' : 'loss'}`;
      status(
        `${holding.name} sold · ${amount.toLocaleString('en-US')} GP net · ${tax.toLocaleString('en-US')} GP tax${profit}`,
      );
      return true;
    } catch (error) {
      status(error.message);
      return false;
    }
  }
  function saveFlips(positions) {
    actions.saveFlips(positions);
    changed();
  }
  function addFlip(item, quantity = 1) {
    try {
      if (!actions.addFlip(item, quantity)) return;
      changed();
      renderFlips();
      searchItems('flipping');
      status(item.name + ' added to active flips');
      return true;
    } catch (error) {
      status(error.message);
    }
  }
  function removeFlip(index) {
    try {
      const item = actions.removeFlip(index);
      changed();
      renderFlips();
      searchItems('flipping');
      status(item.name + ' removed from active flips');
    } catch (error) {
      status(error.message);
    }
  }
  function reorderItems(type, from, to) {
    try {
      actions.reorderItems(type, from, to);
      changed();
      if (type === 'flip') renderFlips();
      else renderEditor();
      status('Item order saved locally');
      return true;
    } catch (error) {
      status(error.message);
      return false;
    }
  }
  function undoRemove() {
    try {
      const removed = actions.undoRemove();
      if (!removed) return;
      changed();
      renderEditor();
      searchItems('holdings');
      $('undoRemove').hidden = actions.undoHistory.length === 0;
      status(
        removed.isSell
          ? 'Sale undone; item restored and sale amount deducted'
          : 'Item restored',
      );
    } catch (error) {
      status(error.message);
    }
  }
  function undoFlipRemove() {
    try {
      const item = actions.undoFlipRemove();
      if (!item) return;
      changed();
      renderFlips();
      searchItems('flipping');
      status(item.name + ' restored to active flips');
    } catch (error) {
      status(error.message);
    }
  }
  return {
    addItem,
    moveHolding,
    removeItem,
    sellHolding,
    saveFlips,
    addFlip,
    removeFlip,
    reorderItems,
    undoRemove,
    undoFlipRemove,
  };
}
