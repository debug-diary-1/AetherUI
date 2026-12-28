/**
 * An export from the grid's menu that fails: the person who asked for it has no promise to
 * look at, so the grid says it. An export that was stopped, by the person or by the page, is
 * not a failure and is not announced as one.
 */
import { expect } from '@open-wc/testing';
import type { AeGrid } from '../src/index';
import { mount, press, root } from './helpers';
import { mouseClick as mouse } from './input';
import { wait } from './server-fake';

type Format = 'csv' | 'xlsx';
const FORMATS: Format[] = ['csv', 'xlsx'];
const MENU = { csv: 'CSV (current view)', xlsx: 'Excel (current view)' };
const columns = [
  { id: 'id', header: 'Id', type: 'number' as const, width: 90 },
  { id: 'city', header: 'City', width: 160 },
];

/** Rows that take a quarter of a millisecond each to read while `slow.on`: an export that lasts. */
function slowRows(count: number) {
  const slow = { on: false };
  const data = Array.from({ length: count }, (_, i) => {
    const record = { id: i + 1 } as { id: number; city: string };
    Object.defineProperty(record, 'city', {
      enumerable: true,
      get() {
        if (slow.on) {
          const until = performance.now() + 0.25;
          while (performance.now() < until);
        }
        return `City ${i % 7}`;
      },
    });
    return record;
  });
  return { slow, data };
}

/** What the page does around an export: the events, the files it is asked to save, what is said. */
function watch(grid: AeGrid) {
  const log: string[] = [];
  const saved: string[] = [];
  const said: string[] = [];
  grid.addEventListener('ae-grid-export-start', () => log.push('start'));
  grid.addEventListener('ae-grid-export', () => log.push('export'));
  const capture = (event: MouseEvent) => {
    const link = event.target;
    if (!(link instanceof HTMLAnchorElement) || !link.hasAttribute('download')) return;
    saved.push(link.download);
    event.preventDefault();
  };
  document.addEventListener('click', capture, true);
  // Everything the live region says while the test runs, in order.
  const hear = new MutationObserver(() => {
    const text = document.querySelector('[data-ae-grid-announcer]')?.textContent ?? '';
    if (text && said[said.length - 1] !== text) said.push(text);
  });
  hear.observe(document.body, { subtree: true, childList: true, characterData: true });
  return {
    log,
    saved,
    said,
    restore() {
      document.removeEventListener('click', capture, true);
      hear.disconnect();
    },
  };
}

/** A browser without room for a file makes the Blob all the same: reading it fails. */
function noRoom(): { reads: number; restore(): void } {
  const read = Blob.prototype.arrayBuffer;
  const state = {
    reads: 0,
    restore() {
      Blob.prototype.arrayBuffer = read;
    },
  };
  Blob.prototype.arrayBuffer = function () {
    state.reads++;
    return Promise.reject(new DOMException('The file could not be read', 'NotReadableError'));
  };
  return state;
}

const live = () => document.querySelector('[data-ae-grid-announcer]')?.textContent ?? '';
const notice = (grid: AeGrid) => root(grid).querySelector<HTMLElement>('[part~="export-progress"]');
const noticeText = (grid: AeGrid) =>
  root(grid).querySelector('[part~="export-progress-text"]')?.textContent ?? '';

/** Choose an item of the Export submenu, as a person does from a cell. */
async function fromMenu(grid: AeGrid, format: Format): Promise<HTMLElement> {
  const target = grid.getCellElement(1, 'city') as HTMLElement;
  const box = target.getBoundingClientRect();
  await mouse(box.left + 6, box.top + 6);
  target.dispatchEvent(
    new MouseEvent('contextmenu', {
      bubbles: true,
      composed: true,
      cancelable: true,
      button: 2,
      clientX: box.left + 6,
      clientY: box.top + 6,
    }),
  );
  await grid.whenIdle();
  const item = (label: string) =>
    [...root(grid).querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
      (el) => el.querySelector('.menu-label')?.textContent === label,
    ) as HTMLElement;
  item('Export').focus();
  press(grid, 'ArrowRight');
  item(MENU[format]).click();
  return target;
}

async function until(check: () => boolean, what: string, ms = 8000): Promise<void> {
  const end = performance.now() + ms;
  while (!check()) {
    if (performance.now() > end) throw new Error(`timed out waiting for ${what}`);
    await wait(20);
  }
}

/** Focus is on the cell the menu was opened from: in the grid, not on the page's body. */
function expectFocusOn(grid: AeGrid, cell: HTMLElement): void {
  expect(document.activeElement).to.equal(grid);
  expect(root(grid).activeElement).to.equal(cell);
  expect(root(grid).querySelector('[role="menu"]')).to.equal(null);
}

describe('<ae-grid> export from the menu: a file the browser could not keep', () => {
  for (const format of FORMATS) {
    const label = format.toUpperCase();

    it(`says that a ${format} export failed, and closes its progress`, async () => {
      const { slow, data } = slowRows(8000);
      const grid = await mount({ columns, data, rowId: 'id', locale: 'en-US' });
      const seen = watch(grid);
      const store = noRoom();
      try {
        slow.on = true;
        const cell = await fromMenu(grid, format);
        await until(() => /\d of 8,000 rows$/.test(noticeText(grid)), 'the progress of the export');
        expect(noticeText(grid)).to.match(new RegExp(`^Exporting to ${label}: `));
        expectFocusOn(grid, cell);
        // The rest of the rows is read at once; the file is then made and cannot be kept.
        slow.on = false;
        await until(() => notice(grid) === null, 'the notice to close');
        await until(() => live() === 'Export failed', 'the failure to be said');
        await wait(150);
        expect(store.reads).to.equal(1);
        expect(seen.said[seen.said.length - 1]).to.equal('Export failed');
        expect(seen.said.some((text) => text.startsWith('Exported '))).to.equal(false);
        expect(notice(grid)).to.equal(null);
        expect(seen.log).to.deep.equal(['start']);
        expect(seen.saved).to.deep.equal([]);
        expectFocusOn(grid, cell);
        // The keyboard still moves from that cell.
        press(grid, 'ArrowDown');
        await grid.whenIdle();
        expect(root(grid).activeElement).to.equal(grid.getCellElement(2, 'city'));
      } finally {
        slow.on = false;
        store.restore();
        seen.restore();
      }
    });

    it(`says that a ${format} export failed when it failed before its progress was shown`, async () => {
      const { data } = slowRows(40);
      const grid = await mount({ columns, data, rowId: 'id', locale: 'en-US' });
      const seen = watch(grid);
      const store = noRoom();
      try {
        const cell = await fromMenu(grid, format);
        await until(() => live() === 'Export failed', 'the failure to be said');
        // Longer than the notice waits before it shows itself.
        await wait(600);
        expect(notice(grid)).to.equal(null);
        expect(live()).to.equal('Export failed');
        expect(seen.log).to.deep.equal(['start']);
        expect(seen.saved).to.deep.equal([]);
        expectFocusOn(grid, cell);
      } finally {
        store.restore();
        seen.restore();
      }
      // The same choice, once the browser has room again, is an export as ever.
      const again = watch(grid);
      try {
        await fromMenu(grid, format);
        await until(() => again.log.includes('export'), 'the export');
        await wait(100);
        expect(live()).to.equal(`Exported 40 rows to ${label}`);
        expect(again.said.includes('Export failed')).to.equal(false);
        expect(again.saved.length).to.equal(1);
      } finally {
        again.restore();
      }
    });

    it(`does not call a ${format} export that the person cancelled a failure`, async () => {
      const { slow, data } = slowRows(8000);
      const grid = await mount({ columns, data, rowId: 'id', locale: 'en-US' });
      const seen = watch(grid);
      try {
        slow.on = true;
        const cell = await fromMenu(grid, format);
        await until(() => /\d of 8,000 rows$/.test(noticeText(grid)), 'the progress of the export');
        const button = root(grid).querySelector('[part~="export-cancel"]') as HTMLButtonElement;
        const at = button.getBoundingClientRect();
        await mouse(at.left + at.width / 2, at.top + at.height / 2);
        await until(() => notice(grid) === null, 'the notice to close');
        slow.on = false;
        await wait(300);
        expect(live()).to.equal('Export cancelled');
        expect(seen.said.includes('Export failed')).to.equal(false);
        expect(seen.log).to.deep.equal(['start']);
        expect(seen.saved).to.deep.equal([]);
        // The button that was pressed is gone; focus is back in the grid, on the cell.
        expectFocusOn(grid, cell);
      } finally {
        slow.on = false;
        seen.restore();
      }
    });

    it(`does not call a ${format} export that the page refused a failure`, async () => {
      const { data } = slowRows(40);
      const grid = await mount({ columns, data, rowId: 'id', locale: 'en-US' });
      const seen = watch(grid);
      grid.addEventListener('ae-grid-export-start', (event) => event.preventDefault());
      try {
        const cell = await fromMenu(grid, format);
        await until(() => seen.log.length > 0, 'the start of the export');
        await wait(600);
        expect(seen.said.includes('Export failed')).to.equal(false);
        expect(seen.said.some((text) => text.startsWith('Exported '))).to.equal(false);
        expect(notice(grid)).to.equal(null);
        expect(seen.log).to.deep.equal(['start']);
        expect(seen.saved).to.deep.equal([]);
        expectFocusOn(grid, cell);
      } finally {
        seen.restore();
      }
    });
  }
});
