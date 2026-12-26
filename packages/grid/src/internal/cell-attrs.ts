/**
 * Attributes of a cell (a body cell or a header cell) that more than one layer writes. A cell has one `part`, one
 * `aria-description` and one `aria-describedby`, and several layers each own a piece of them (a
 * tone and a pending mark are both part names; a note and a formula error are both
 * descriptions). Each layer names itself as the owner of its piece and sets or removes only
 * that; the attribute is the pieces of all owners together, in a fixed order.
 *
 * Cells are recycled, so an owner must remove its piece when the cell stops needing it, exactly
 * as it would have removed its own attribute.
 */

type Pieces = Map<string, string>;

const parts = new WeakMap<HTMLElement, Pieces>();
const descriptions = new WeakMap<HTMLElement, Pieces>();
const references = new WeakMap<HTMLElement, Pieces>();

/** Owners in the order their pieces are written. */
const ORDER = ['tone', 'pending', 'formula', 'note', 'filter', 'tooltip'];

function update(
  store: WeakMap<HTMLElement, Pieces>,
  cell: HTMLElement,
  owner: string,
  piece: string | null,
): string | null {
  let pieces = store.get(cell);
  if (!piece) {
    if (!pieces || !pieces.has(owner)) return null;
    pieces.delete(owner);
  } else {
    if (!pieces) store.set(cell, (pieces = new Map()));
    if (pieces.get(owner) === piece) return null;
    pieces.set(owner, piece);
  }
  const out: string[] = [];
  for (const name of ORDER) {
    const value = pieces.get(name);
    if (value) out.push(value);
  }
  for (const [name, value] of pieces) if (!ORDER.includes(name)) out.push(value);
  if (pieces.size === 0) store.delete(cell);
  return out.join(' ');
}

/** One owner's part name of a cell beside `cell` (`tone-positive`, `cell-pending`); null removes it. */
export function setCellPart(cell: HTMLElement, owner: string, name: string | null): void {
  const joined = update(parts, cell, owner, name);
  if (joined !== null) cell.setAttribute('part', joined ? `cell ${joined}` : 'cell');
}

/** One owner's sentence of a cell's `aria-description`; null removes it. */
export function setCellDescription(cell: HTMLElement, owner: string, text: string | null): void {
  const joined = update(descriptions, cell, owner, text);
  if (joined === null) return;
  if (joined) cell.setAttribute('aria-description', joined);
  else cell.removeAttribute('aria-description');
}

/** One owner's ids (space separated) in a cell's `aria-describedby`; null removes them. */
export function setCellDescribedBy(cell: HTMLElement, owner: string, ids: string | null): void {
  const joined = update(references, cell, owner, ids);
  if (joined === null) return;
  if (joined) cell.setAttribute('aria-describedby', joined);
  else cell.removeAttribute('aria-describedby');
}
