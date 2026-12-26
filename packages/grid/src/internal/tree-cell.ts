/**
 * The cell of a tree row that shows the hierarchy: the first data column's cell, indented by the
 * row's level, with the toggle in front of its text. The grid's own tree (grouping.ts) and the
 * levels a server delivers (server-levels.ts) mark it the same way, so one theme covers both.
 *
 * The toggle is an element of its own (`part="tree-toggle"`), like the toggle of a group row: a
 * page can style it, and a pointer finds it. It is decoration for assistive technology: what is
 * open is said by `aria-expanded` on the row, and the keyboard opens and closes the row.
 */

export type TreeState = 'open' | 'closed' | 'leaf';

const TOGGLE = 'tree-toggle';

function toggleOf(cell: HTMLElement): HTMLElement | null {
  // Its first child, when it has one: the renderer's text and what layers add come after it.
  const first = cell.firstElementChild;
  return first instanceof HTMLElement && first.classList.contains(TOGGLE) ? first : null;
}

/**
 * Mark a cell as the tree cell of its row. Called on every paint: the renderer resets a cell's
 * classes when it lays it out, and gives its elements to other rows.
 */
export function markTreeCell(cell: HTMLElement, state: TreeState): void {
  if (!cell.classList.contains('tree-cell')) cell.classList.add('tree-cell');
  if (cell.getAttribute('data-tree') !== state) cell.setAttribute('data-tree', state);
  const toggle = toggleOf(cell);
  if (state === 'leaf') {
    // Nothing to open: nothing to press.
    toggle?.remove();
    return;
  }
  if (toggle) return;
  const el = document.createElement('span');
  el.className = TOGGLE;
  el.setAttribute('part', TOGGLE);
  el.setAttribute('aria-hidden', 'true');
  // In front of the text, where it is drawn; the cell's text node stays as it is.
  cell.prepend(el);
}

/** The cell shows another row now, or the rows are no tree any more. */
export function unmarkTreeCell(cell: HTMLElement): void {
  cell.classList.remove('tree-cell');
  cell.removeAttribute('data-tree');
  toggleOf(cell)?.remove();
}

/**
 * Whether a press in a tree cell is on its toggle: anywhere over the toggle's width, at any
 * height of the cell, so the target is as large as the element a page may have restyled.
 */
export function pressedTreeToggle(cell: HTMLElement, event: MouseEvent): boolean {
  const toggle = toggleOf(cell);
  if (!toggle) return false;
  const box = toggle.getBoundingClientRect();
  return box.width > 0 && event.clientX >= box.left && event.clientX <= box.right;
}
