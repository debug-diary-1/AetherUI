/**
 * Keeping sibling elements in the order they are shown in.
 *
 * Header cells are placed by geometry (offsets and `order`), so their order in the document does
 * not matter to the eye. It does to assistive technology, which reads a row in document order.
 * Getting there must not cost anything, though: an element that is taken out of the document and
 * put back loses the focus it holds, and a popup shown inside it (a menu, the find bar, a
 * tooltip) closes. So as few elements as possible are moved, and never one of those.
 */

/** Whether an element must not be re-inserted: it holds the focus or a popup. */
function stays(el: HTMLElement): boolean {
  return el.matches(':focus-within') || el.querySelector('.popup, .tooltip, [popover]') !== null;
}

/**
 * Bring `wanted` into the given order as children of `parent`. Children that are not listed are
 * not touched, and nothing is written when the order is right already. An element that is not
 * a child yet is inserted; when none is, they go in front of `end` (null: at the end).
 *
 * The elements that are in order among themselves already stay (the longest such run, in which
 * an element that must stay counts for more than all others together); the rest is inserted
 * around them. Two elements that must stay and are in the wrong order among themselves cannot
 * both be right: one of them is left where it is, and is put in place once it has let go of the
 * focus or its popup and the row is laid out next.
 */
export function orderChildren(
  parent: Node,
  wanted: readonly HTMLElement[],
  end: Node | null = null,
): void {
  const count = wanted.length;
  const position = new Map<Node, number>();
  for (let i = 0; i < count; i++) position.set(wanted[i], i);
  // The wanted positions in document order.
  const now: number[] = [];
  let sorted = true;
  for (let node = parent.firstChild; node; node = node.nextSibling) {
    const at = position.get(node);
    if (at === undefined) continue;
    if (now.length > 0 && at < now[now.length - 1]) sorted = false;
    now.push(at);
  }
  if (sorted && now.length === count) return;
  // The heaviest increasing run of `now`; an element that must stay outweighs the others.
  const size = now.length;
  const weight = new Float64Array(size);
  const best = new Float64Array(size);
  const from = new Int32Array(size).fill(-1);
  let top = -1;
  for (let i = 0; i < size; i++) {
    weight[i] = stays(wanted[now[i]]) ? count + 1 : 1;
    best[i] = weight[i];
    for (let j = 0; j < i; j++) {
      if (now[j] < now[i] && best[j] + weight[i] > best[i]) {
        best[i] = best[j] + weight[i];
        from[i] = j;
      }
    }
    if (top < 0 || best[i] > best[top]) top = i;
  }
  const kept = new Uint8Array(count);
  let last: HTMLElement | null = null;
  for (let i = top; i >= 0; i = from[i]) {
    kept[now[i]] = 1;
    last ??= wanted[now[i]];
  }
  // Whatever else must stay is left where it is.
  for (let i = 0; i < size; i++) if (weight[i] > 1 && !kept[now[i]]) kept[now[i]] = 2;
  // The others go in front of their successor; those after the last element that stays go
  // behind it.
  let before: Node | null = last ? last.nextSibling : end;
  for (let i = count - 1; i >= 0; i--) {
    const el = wanted[i];
    if (kept[i] === 2) continue;
    if (kept[i] === 0) parent.insertBefore(el, before);
    before = el;
  }
}
