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

/**
 * Stand in for file saves for the length of a play. The grid saves a file by pressing a
 * link with a `download` name that points at a blob URL; here that press is recorded in
 * `saved` as `{ name, blob }` and nothing is written to disk. Blob URLs are still made by
 * the browser (the grid's Worker starts from one).
 * Returns the function that puts the browser's own behaviour back.
 */
export function replaceDownloads(saved) {
  const createObjectURL = URL.createObjectURL;
  const click = HTMLAnchorElement.prototype.click;
  const blobs = new Map();
  URL.createObjectURL = function (blob) {
    const url = createObjectURL.call(URL, blob);
    blobs.set(url, blob);
    return url;
  };
  HTMLAnchorElement.prototype.click = function () {
    if (!this.hasAttribute('download')) return click.call(this);
    saved.push({ name: this.download, blob: blobs.get(this.href) ?? null });
    return undefined;
  };
  return () => {
    URL.createObjectURL = createObjectURL;
    HTMLAnchorElement.prototype.click = click;
  };
}

/**
 * Hold the browser's `CompressionStream` shut for the length of a play. The grid deflates
 * the pages of a PDF (and the sheet of an XLSX file) with it, so an export that was started
 * stays unfinished until `release()` is called, however few rows it has and however fast the
 * machine is. A play uses this to act on an export that is still running (its notice, its
 * Cancel button) without depending on how long the export takes.
 * `restore()` lets everything through and puts the browser's own stream back.
 */
export function holdCompression() {
  const Real = globalThis.CompressionStream;
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  globalThis.CompressionStream = class {
    constructor(format) {
      const held = new TransformStream({
        async transform(chunk, controller) {
          await gate;
          controller.enqueue(chunk);
        },
      });
      this.writable = held.writable;
      this.readable = held.readable.pipeThrough(new Real(format));
    }
  };
  return {
    release,
    restore() {
      release();
      globalThis.CompressionStream = Real;
    },
  };
}

/** The middle of an element, in viewport pixels. */
export const centreOf = (element) => {
  const box = element.getBoundingClientRect();
  return [Math.round(box.left + box.width / 2), Math.round(box.top + box.height / 2)];
};

const elementAt = (x, y) => {
  let element = document.elementFromPoint(x, y) ?? document.documentElement;
  for (;;) {
    const inner = element.shadowRoot?.elementFromPoint(x, y);
    if (!inner || inner === element) return element;
    element = inner;
  }
};

const firePointer = (type, [x, y], buttons) =>
  elementAt(x, y).dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      composed: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      pointerId: 1,
      pointerType: 'mouse',
      isPrimary: true,
      button: type === 'pointermove' ? -1 : 0,
      buttons,
    }),
  );

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));

/**
 * A drag made of pointer events, as a mouse makes them: the button goes down at `from`, the
 * pointer moves to `to` in a few steps (one per frame) and stays there with the button held.
 * Returns the function that lets the button go at that place. Every event is sent to the
 * element that is under the point at that moment.
 */
export async function pointerDrag(from, to, steps = 6) {
  firePointer('pointerdown', from, 1);
  for (let step = 1; step <= steps; step++) {
    const at = [0, 1].map((axis) => from[axis] + ((to[axis] - from[axis]) * step) / steps);
    firePointer('pointermove', at, 1);
    await nextFrame();
  }
  return () => firePointer('pointerup', to, 0);
}

/**
 * A small TrueType font made in the page, for the stories that hand a font to `exportPdf()`:
 * it has one glyph, a box, for every character of `text` (characters of the basic plane),
 * with a Unicode character map of format 4. No font file is fetched or shipped. A real page
 * loads a real font; this one only shows what the export does with a font it is given.
 */
export function makeBoxFont(text, name = 'StoryBoxes') {
  const points = [...new Set(Array.from(text, (ch) => ch.codePointAt(0)))]
    .filter((point) => point <= 0xffff)
    .sort((a, b) => a - b);
  const bytes = () => {
    const out = [];
    const api = {
      u8: (value) => (out.push(value & 0xff), api),
      u16: (value) => (out.push((value >> 8) & 0xff, value & 0xff), api),
      u32: (value) => (
        out.push((value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff),
        api
      ),
      text: (value) => (Array.from(value, (ch) => out.push(ch.charCodeAt(0))), api),
      bytes: (value) => (out.push(...value), api),
      pad: () => {
        while (out.length % 4 !== 0) out.push(0);
        return api;
      },
      get length() {
        return out.length;
      },
      done: () => new Uint8Array(out),
    };
    return api;
  };
  const width = 600;
  // One outline for every character: a box 600 wide and 700 high.
  const box = bytes().u16(1).u16(0).u16(0).u16(width).u16(700).u16(3).u16(0);
  for (let i = 0; i < 4; i++) box.u8(0x01);
  for (const x of [0, width, 0, -width]) box.u16(x);
  for (const y of [0, 0, 700, -700]) box.u16(y);
  const outline = box.pad().done();
  const count = points.length + 1; // glyph 0 is empty
  const glyf = bytes();
  const loca = bytes().u32(0);
  for (let i = 0; i < points.length; i++) {
    loca.u32(glyf.length);
    glyf.bytes(outline);
  }
  loca.u32(glyf.length);
  const head = bytes().u32(0x00010000).u32(0x00010000).u32(0).u32(0x5f0f3cf5).u16(0x000b).u16(1000);
  head
    .u32(0)
    .u32(0)
    .u32(0)
    .u32(0)
    .u16(0)
    .u16(-200)
    .u16(1000)
    .u16(800)
    .u16(0)
    .u16(8)
    .u16(2)
    .u16(1)
    .u16(0);
  const hhea = bytes().u32(0x00010000).u16(800).u16(-200).u16(0).u16(1000);
  for (let i = 0; i < 11; i++) hhea.u16(0);
  hhea.u16(count);
  const maxp = bytes().u32(0x00010000).u16(count);
  for (let i = 0; i < 13; i++) maxp.u16(i === 0 ? 4 : i === 1 ? 1 : 0);
  const hmtx = bytes().u16(500).u16(0);
  for (let i = 0; i < points.length; i++) hmtx.u16(width).u16(0);
  // A character map of format 4: one segment for every character.
  const segments = points.length + 1;
  const map = bytes()
    .u16(4)
    .u16(16 + segments * 8)
    .u16(0)
    .u16(segments * 2)
    .u16(0)
    .u16(0)
    .u16(0);
  for (const point of points) map.u16(point);
  map.u16(0xffff).u16(0);
  for (const point of points) map.u16(point);
  map.u16(0xffff);
  points.forEach((point, index) => map.u16(index + 1 - point));
  map.u16(1);
  for (let i = 0; i < segments; i++) map.u16(0);
  const cmap = bytes().u16(0).u16(1).u16(3).u16(1).u32(12).bytes(map.done());
  const names = bytes()
    .u16(0)
    .u16(1)
    .u16(18)
    .u16(3)
    .u16(1)
    .u16(0x409)
    .u16(6)
    .u16(name.length * 2)
    .u16(0);
  for (const ch of name) names.u16(ch.charCodeAt(0));
  const tables = [
    ['cmap', cmap.done()],
    ['glyf', glyf.done()],
    ['head', head.done()],
    ['hhea', hhea.done()],
    ['hmtx', hmtx.done()],
    ['loca', loca.done()],
    ['maxp', maxp.done()],
    ['name', names.done()],
  ];
  const file = bytes().u32(0x00010000).u16(tables.length).u16(128).u16(3).u16(0);
  let offset = 12 + tables.length * 16;
  for (const [tag, table] of tables) {
    file.text(tag).u32(0).u32(offset).u32(table.length);
    offset += (table.length + 3) & ~3;
  }
  for (const [, table] of tables) file.bytes(table).pad();
  return file.done();
}

/** Resolves when the grid is not busy: no slice-wise job (a fill, a count, a chart) is running. */
export const notBusy = async (grid) => {
  await grid.whenIdle();
  while (grid.getAttribute('aria-busy') === 'true') {
    await new Promise((resolve) => {
      const observer = new MutationObserver(() => {
        observer.disconnect();
        resolve();
      });
      observer.observe(grid, { attributes: true, attributeFilter: ['aria-busy'] });
    });
    await grid.whenIdle();
  }
};

// ── A server in the page ─────────────────────────────────────────────────────

const fieldOf = (entry) => (typeof entry === 'string' ? entry : entry.column);
const byKey = (a, b) =>
  typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'en');

function reduce(rows, column, aggregate) {
  const numbers = rows.map((row) => row[column]).filter((value) => typeof value === 'number');
  switch (aggregate) {
    case 'count':
      return rows.length;
    case 'avg':
      return numbers.length > 0 ? numbers.reduce((a, b) => a + b, 0) / numbers.length : null;
    case 'min':
      return numbers.length > 0 ? Math.min(...numbers) : null;
    case 'max':
      return numbers.length > 0 ? Math.max(...numbers) : null;
    default:
      return Math.round(numbers.reduce((a, b) => a + b, 0) * 100) / 100;
  }
}

const buckets = (rows, field) => {
  const map = new Map();
  for (const row of rows) {
    if (!map.has(row[field])) map.set(row[field], []);
    map.get(row[field]).push(row);
  }
  return [...map].toSorted(([a], [b]) => byKey(a, b));
};

/**
 * A stand-in for an endpoint, for stories with `remote`. It holds all rows and answers
 * `ae-grid-rows-request` from them: flat blocks and pages, one level of groups
 * (`remote.group`), the children of a row (`remote.tree`), one level of a pivot
 * (`remote.pivot`) and the rows of a detail (`detail.remote`).
 *
 * Nothing here depends on the clock. An answer is given in a later task, as a real one
 * would be. A play waits for what it caused, never for a time: `requested(count)` and
 * `nextRequest()` resolve when the grid has asked, and `settled(grid)` when every request
 * has been answered and nothing in the grid is loading. `hold()` keeps the answers back
 * until `release()`.
 *
 * `view(request)` gives the rows a request is about, filtered and sorted (see
 * `createRowServer`); `parentField` names the field that holds a row's parent id.
 */
export function createFakeServer({ rows, view, rowId = 'id', parentField, detailRows }) {
  const requests = [];
  const waiting = [];
  let open = 0;
  let held = false;
  // Whoever waits for a request or an answer is told when one arrives.
  let watchers = [];
  const tell = () => {
    for (const watcher of watchers.splice(0)) watcher();
  };
  const told = () => new Promise((resolve) => watchers.push(resolve));

  const loading = (grid) =>
    grid.getAttribute('aria-busy') === 'true' ||
    grid.shadowRoot.querySelector('[aria-busy="true"], [part~="detail-loading"]') !== null;
  /** Resolves when the grid's loading state changes, or a request or an answer arrives. */
  const changed = (grid) =>
    new Promise((resolve) => {
      const observer = new MutationObserver(done);
      function done() {
        observer.disconnect();
        resolve();
      }
      const what = { attributes: true, attributeFilter: ['aria-busy'] };
      observer.observe(grid, what);
      observer.observe(grid.shadowRoot, { ...what, childList: true, subtree: true });
      watchers.push(done);
    });

  const inside = (list, fields, keys) =>
    list.filter((row) => keys.every((key, index) => row[fields[index]] === key));

  const groupLevel = (list, request) => {
    const fields = request.group.map(fieldOf);
    const keys = request.groupKeys ?? [];
    const members = inside(list, fields, keys);
    if (keys.length >= fields.length) {
      return {
        rows: members.slice(request.startRow, request.endRow),
        rowCount: members.length,
      };
    }
    const aggregates = (of) =>
      Object.fromEntries(
        (request.aggregates ?? []).map(({ column, aggregate }) => [
          column,
          reduce(of, column, aggregate),
        ]),
      );
    let groups = buckets(members, fields[keys.length]).map(([key, of]) => ({
      key,
      count: of.length,
      childCount:
        keys.length + 1 < fields.length ? buckets(of, fields[keys.length + 1]).length : of.length,
      aggregates: aggregates(of),
    }));
    if (request.group[keys.length].direction === 'desc') groups = groups.toReversed();
    const answer = {
      groups: groups.slice(request.startRow, request.endRow),
      rowCount: groups.length,
    };
    if (keys.length === 0 && request.grandTotal) {
      answer.total = { count: members.length, aggregates: aggregates(members) };
    }
    return answer;
  };

  const treeLevel = (list, request) => {
    const parent = request.parentId ?? null;
    const children = list.filter((row) => (row[parentField] ?? null) === parent);
    return {
      rows: children.slice(request.startRow, request.endRow).map((row) => ({
        ...row,
        childCount: rows.filter((other) => other[parentField] === row[rowId]).length,
      })),
      rowCount: children.length,
    };
  };

  const pivotLevel = (list, request) => {
    const { pivot } = request;
    const rowFields = pivot.rows.map(fieldOf);
    const columnFields = pivot.columns.map(fieldOf);
    const keys = request.groupKeys ?? [];
    // The generated columns are those of the whole result, whatever level is asked for.
    const combinations = columnFields.reduce(
      (sets, field) =>
        sets.flatMap(({ keys: outer, of }) =>
          buckets(of, field).map(([key, rest]) => ({ keys: [...outer, key], of: rest })),
        ),
      [{ keys: [], of: list }],
    );
    const pivotColumns = combinations.flatMap((combination, c) =>
      pivot.values.map((value, v) => ({
        field: `c${c}v${v}`,
        keys: combination.keys,
        column: value.column,
        aggregate: value.aggregate,
      })),
    );
    if (pivot.rowTotals) {
      pivot.values.forEach((value, v) =>
        pivotColumns.push({
          field: `t${v}`,
          total: true,
          column: value.column,
          aggregate: value.aggregate,
        }),
      );
    }
    const values = (of) =>
      Object.fromEntries(
        pivotColumns.map((column) => [
          column.field,
          reduce(
            column.total ? of : inside(of, columnFields, column.keys),
            column.column,
            column.aggregate,
          ),
        ]),
      );
    const members = inside(list, rowFields, keys);
    let groups = buckets(members, rowFields[keys.length]).map(([key, of]) => ({
      key,
      childCount:
        keys.length + 1 < rowFields.length ? buckets(of, rowFields[keys.length + 1]).length : 0,
      values: values(of),
    }));
    // A sort on a generated column arrives as "which cell", not as a column id.
    const [order] = request.pivotSort ?? [];
    if (order) {
      const sign = order.direction === 'desc' ? -1 : 1;
      const sorted = pivotColumns.find(
        (column) =>
          column.column === order.column &&
          (order.aggregate === undefined || column.aggregate === order.aggregate) &&
          (order.by === 'total'
            ? column.total === true
            : !column.total && column.keys.join('\n') === (order.keys ?? []).join('\n')),
      );
      groups = groups.toSorted((a, b) =>
        order.by === 'rows' || !sorted
          ? sign * byKey(a.key, b.key)
          : sign * (a.values[sorted.field] - b.values[sorted.field]),
      );
    }
    const answer = {
      groups: groups.slice(request.startRow, request.endRow),
      rowCount: groups.length,
      pivotColumns,
    };
    if (keys.length === 0 && pivot.grandTotal) answer.total = { values: values(members) };
    return answer;
  };

  const answerTo = (request) => {
    if (request.detailOf !== undefined) return { rows: detailRows(request.detailOf) };
    const list = view ? view(rows, request) : rows;
    if (request.pivot) return pivotLevel(list, request);
    if ('parentId' in request) return treeLevel(list, request);
    if (request.group?.length > 0) return groupLevel(list, request);
    return { rows: list.slice(request.startRow, request.endRow), rowCount: list.length };
  };

  const deliver = (grid, request) => {
    grid.provideRows(request.requestId, answerTo(request));
    open -= 1;
    tell();
  };

  return {
    /** All rows; a story that changes the "database" changes this array. */
    rows,
    /** The detail of every request so far, oldest first. */
    requests,
    /** The listener for `ae-grid-rows-request`. */
    answer(event) {
      const grid = event.currentTarget;
      const request = event.detail;
      requests.push(request);
      open += 1;
      tell();
      if (held) waiting.push([grid, request]);
      else setTimeout(() => deliver(grid, request), 0);
    },
    /** Keep the answers back, so the rows stay loading. */
    hold() {
      held = true;
    },
    /** Give the answers that were kept back, and answer at once from now on. */
    release() {
      held = false;
      for (const [grid, request] of waiting.splice(0)) deliver(grid, request);
    },
    /** Resolves when the grid has asked at least `count` times since the story began. */
    async requested(count) {
      while (requests.length < count) await told();
    },
    /** Resolves when the grid asks once more: take it before the action that makes it ask. */
    nextRequest() {
      return this.requested(requests.length + 1);
    },
    /** Resolves when every request has been answered and nothing in the grid is loading. */
    async settled(grid) {
      for (;;) {
        while (open > 0) await told();
        await grid.whenIdle();
        if (open > 0) continue;
        if (!loading(grid)) return;
        await changed(grid);
      }
    },
  };
}
