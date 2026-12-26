// Shared pieces of the grid stories: layout styles and helpers for the play functions.
// This is a plain module, not a story file, so nothing exported here becomes a story.

export const storyStyle = 'display: flex; flex-direction: column; gap: 12px;';
export const toolbarStyle = 'display: flex; flex-wrap: wrap; align-items: center; gap: 8px;';
export const statusStyle = 'margin: 0; font-size: 0.875rem; color: var(--ae-text-secondary);';
export const jsonStyle =
  'box-sizing: border-box; width: 100%; font: 0.8125rem/1.5 ui-monospace, monospace; padding: 8px; ' +
  'color: var(--ae-text-primary); background: var(--ae-bg-secondary); ' +
  'border: 1px solid var(--ae-border-primary); border-radius: 6px;';

export const storyOf = (node) => node.closest('[data-grid-story]');
export const gridOf = (event) => storyOf(event.currentTarget).querySelector('ae-grid');
export const setStatus = (node, text) => {
  const status = storyOf(node)?.querySelector('[data-grid-status]');
  if (status && status.textContent !== text) status.textContent = text;
};
export const statusOf = (canvasElement) => canvasElement.querySelector('[data-grid-status]');
export const button = (canvasElement, name) =>
  [...canvasElement.querySelectorAll('ae-button')].find(
    (element) => element.textContent.trim() === name,
  );

// Rows and cells live in the grid's open shadow root, so the play functions reach them
// through the grid's own methods and its documented parts.
export const gridIn = (canvasElement) => canvasElement.querySelector('ae-grid');
export const part = (grid, name) => grid.shadowRoot.querySelector(`[part~="${name}"]`);
export const parts = (grid, name) => [...grid.shadowRoot.querySelectorAll(`[part~="${name}"]`)];
export const headerCell = (grid, columnId) =>
  parts(grid, 'header-cell').find((cell) => cell.dataset.columnId === columnId);

/** Brings a column into the viewport: columns outside it are not in the DOM. */
export const showColumn = async (grid, columnId) => {
  grid.scrollToColumn(columnId);
  await grid.whenIdle();
};

/** A cell of a column, with the column scrolled into view first. */
export const cellOf = async (grid, rowIndex, columnId) => {
  await showColumn(grid, columnId);
  return grid.getCellElement(rowIndex, columnId);
};

export const focusedElement = () => {
  let element = document.activeElement;
  while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
  return element;
};

export const pause = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

export const rowsOnDisplay = (grid) =>
  Array.from({ length: grid.rowCount }, (_, index) => grid.getRow(index));

/** The items of the menu that is open (the innermost one), by their text. */
export const menuItems = (grid, menuPart = 'menu') =>
  [...(parts(grid, menuPart).at(-1)?.querySelectorAll('[role^="menuitem"]') ?? [])].map((item) => ({
    item,
    text: item.textContent.trim(),
  }));
export const menuItem = (grid, text, menuPart = 'menu') =>
  menuItems(grid, menuPart).find((entry) => entry.text === text)?.item;

/** Resolves with the detail of the next event of that type. */
export const nextEvent = (target, type) =>
  new Promise((resolve) =>
    target.addEventListener(type, (event) => resolve(event.detail), { once: true }),
  );

/**
 * Replace `navigator.clipboard` for the length of a play: what is written is recorded in
 * `written`, and reading gives `text`. A play that copies, cuts or pastes uses this, so
 * it does not depend on the clipboard permission of the browser it runs in.
 * Returns the function that puts the browser's own clipboard back.
 */
export function replaceClipboard(written, text = '') {
  const original = Object.getOwnPropertyDescriptor(Navigator.prototype, 'clipboard');
  const stand = {
    async write(items) {
      written.push(items);
    },
    async writeText(value) {
      written.push(value);
    },
    async readText() {
      return text;
    },
  };
  Object.defineProperty(Navigator.prototype, 'clipboard', {
    configurable: true,
    get: () => stand,
  });
  return () => {
    if (original) Object.defineProperty(Navigator.prototype, 'clipboard', original);
    else delete Navigator.prototype.clipboard;
  };
}
