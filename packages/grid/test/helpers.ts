import { fixture, html } from '@open-wc/testing';
import { defineAeGrid } from '../src/index';
import type { AeGrid } from '../src/index';

defineAeGrid();

/** Mount a grid with an explicit size and wait until it has rendered. */
export async function mount(
  props: Partial<AeGrid> & Record<string, unknown>,
  size = { width: 800, height: 400 },
): Promise<AeGrid> {
  const grid = await fixture<AeGrid>(
    html`<ae-grid
      aria-label="Test grid"
      style="width:${size.width}px;height:${size.height}px"
    ></ae-grid>`,
  );
  Object.assign(grid, props);
  await grid.whenIdle();
  return grid;
}

export const root = (grid: AeGrid) => grid.shadowRoot as ShadowRoot;
export const viewport = (grid: AeGrid) =>
  root(grid).querySelector('[part="viewport"]') as HTMLElement;

/**
 * Where rows of the view are rendered: the body, and the band below it that shows the total row
 * (the last row of the view, kept in sight there).
 */
export const VIEW_ROWS = ':is([part="body"], [data-band="total"])';

/** Rendered rows of the view in visual order. */
export function rows(grid: AeGrid): HTMLElement[] {
  return [...root(grid).querySelectorAll<HTMLElement>(`${VIEW_ROWS} [role="row"]`)].sort(
    (a, b) => Number(a.getAttribute('aria-rowindex')) - Number(b.getAttribute('aria-rowindex')),
  );
}

/** Rendered row for a view index (0-based), if it is in the DOM. */
export function row(grid: AeGrid, index: number): HTMLElement | null {
  return root(grid).querySelector<HTMLElement>(
    `${VIEW_ROWS} [role="row"][aria-rowindex="${index + 2}"]`,
  );
}

/** Cells of a row element in column order. */
export function cells(rowEl: Element): HTMLElement[] {
  return [...rowEl.querySelectorAll<HTMLElement>('[role="gridcell"],[role="columnheader"]')].sort(
    (a, b) => Number(a.getAttribute('aria-colindex')) - Number(b.getAttribute('aria-colindex')),
  );
}

export const texts = (rowEl: Element) => cells(rowEl).map((cell) => cell.textContent ?? '');

/** Cell at a view row (or -1 for the header) and one-based column index. */
export function cell(grid: AeGrid, rowIndex: number, colIndex: number): HTMLElement | null {
  const rowEl =
    rowIndex === -1
      ? root(grid).querySelector('[part="header"] [role="row"]')
      : row(grid, rowIndex);
  return rowEl?.querySelector<HTMLElement>(`[aria-colindex="${colIndex}"]`) ?? null;
}

/** Cells of the row of column headers (the last header row when there are header groups). */
export const headerCells = (grid: AeGrid) =>
  cells(root(grid).querySelector('[part="header"] > .header-row') as Element);

/** Text of the first column of every rendered row that is inside the visible viewport. */
export function visibleRows(grid: AeGrid): HTMLElement[] {
  const box = viewport(grid).getBoundingClientRect();
  const headerBottom = (
    root(grid).querySelector('[part="header"]') as HTMLElement
  ).getBoundingClientRect().bottom;
  return rows(grid).filter((el) => {
    const r = el.getBoundingClientRect();
    return r.bottom > headerBottom + 0.5 && r.top < box.bottom - 0.5;
  });
}

export async function scrollTo(grid: AeGrid, top: number, left?: number): Promise<void> {
  const el = viewport(grid);
  el.scrollTop = top;
  if (left !== undefined) el.scrollLeft = left;
  el.dispatchEvent(new Event('scroll'));
  await grid.whenIdle();
}

export function columnar(rowCount: number, columnCount = 4) {
  const columns: Record<string, ArrayLike<unknown>> = {};
  const defs = [];
  for (let c = 0; c < columnCount; c++) {
    const values = new Float64Array(rowCount);
    for (let i = 0; i < rowCount; i++)
      values[i] = c === 0 ? i : (Math.imul(i + 1, 2654435761 + c) >>> 0) % 100000;
    columns[`c${c}`] = values;
    defs.push({ id: `c${c}`, header: `C${c}`, type: 'number' as const, width: 120 });
  }
  return { data: { columns, rowCount }, columns: defs };
}

/** Press a key on whatever has focus inside the grid. Returns false when the grid handled it. */
export function press(grid: AeGrid, key: string, init: KeyboardEventInit = {}): boolean {
  const target = root(grid).activeElement ?? grid;
  return target.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, composed: true, cancelable: true, ...init }),
  );
}

/** The focused cell as [aria-rowindex of its row, aria-colindex]. */
export function focused(grid: AeGrid): [number, number] | null {
  const el = root(grid).activeElement;
  if (!el) return null;
  return [
    // A header group cell of a pinned column sits in a container inside its row.
    Number(el.closest('[role="row"]')?.getAttribute('aria-rowindex')),
    Number(el.getAttribute('aria-colindex')),
  ];
}

export function nextEvent<T>(grid: AeGrid, name: string): Promise<CustomEvent<T>> {
  return new Promise((resolve) =>
    grid.addEventListener(name, (event) => resolve(event as CustomEvent<T>), { once: true }),
  );
}

export interface Person {
  id: string;
  name: string | null;
  amount: number | null;
  joined: string | null;
  active: boolean | null;
  city: string;
}

const NAMES = ['ada', 'Ada', 'grace', 'Linus', 'item 10', 'item 2', 'Émile', 'zoe', 'Bob', 'bob'];
const CITIES = ['Oslo', 'Lima', 'Pune', 'Kyiv'];

/** Deterministic rows with duplicates, mixed case, and empty values. */
export function people(count: number): Person[] {
  const out: Person[] = [];
  for (let i = 0; i < count; i++) {
    const h = (Math.imul(i + 1, 2654435761) >>> 0) % 1000;
    out.push({
      id: `p${i}`,
      name: h % 13 === 0 ? null : NAMES[h % NAMES.length],
      amount: h % 11 === 0 ? null : (h % 50) - 10 + (h % 4) / 4,
      joined:
        h % 17 === 0
          ? null
          : `2024-${String((h % 12) + 1).padStart(2, '0')}-${String((h % 28) + 1).padStart(2, '0')}`,
      active: h % 7 === 0 ? null : h % 2 === 0,
      city: CITIES[h % CITIES.length],
    });
  }
  return out;
}

export const peopleColumns = [
  { id: 'id', header: 'ID', width: 90 },
  { id: 'name', header: 'Name', width: 140 },
  { id: 'amount', header: 'Amount', type: 'number' as const, width: 110 },
  { id: 'joined', header: 'Joined', type: 'date' as const, width: 130 },
  { id: 'active', header: 'Active', type: 'boolean' as const, width: 90 },
  { id: 'city', header: 'City', width: 110 },
];
