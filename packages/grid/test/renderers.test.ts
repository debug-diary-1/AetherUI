import { expect } from '@open-wc/testing';
import { AeGrid as AeGridClass } from '../src/index';
import type { AeGrid, AeGridCellActionEventDetail, AeGridColumn } from '../src/index';
import { cell, columnar, mount, press, root, scrollTo } from './helpers';

// A 1 × 1 transparent PNG.
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

type Row = {
  id: string;
  name: string;
  url: string;
  status: string;
  pct: number | null;
  stars: number | null;
  active: boolean | null;
  avatar: string;
  trend: number[] | string | null;
  note: string;
};

const STATUSES = ['open', 'closed', 'blocked', 'draft'];

function makeRows(count: number): Row[] {
  const out: Row[] = [];
  for (let i = 0; i < count; i++) {
    out.push({
      id: `r${i}`,
      name: `Person ${i}`,
      url: `https://example.com/people/${i}`,
      status: STATUSES[i % 4],
      pct: (i * 13) % 101,
      stars: i % 6,
      active: i % 3 === 0 ? null : i % 3 === 1,
      avatar: PNG,
      trend: [i, i + 3, i - 2, i + 5],
      note: `Note ${i}`,
    });
  }
  return out;
}

const columns: AeGridColumn[] = [
  { id: 'id', header: 'ID', width: 60 },
  {
    id: 'name',
    header: 'Name',
    width: 130,
    cell: { kind: 'link', hrefField: 'url', target: '_blank' },
  },
  {
    id: 'status',
    header: 'Status',
    width: 110,
    cell: {
      kind: 'badge',
      toneMap: { open: 'info', closed: 'positive', blocked: 'negative' },
      tone: 'muted',
    },
  },
  { id: 'pct', header: 'Done', type: 'number', width: 150, cell: { kind: 'progress' } },
  { id: 'stars', header: 'Stars', type: 'number', width: 110, cell: { kind: 'rating' } },
  { id: 'active', header: 'Active', type: 'boolean', width: 80, cell: { kind: 'boolean' } },
  {
    id: 'avatar',
    header: 'Avatar',
    width: 80,
    cell: { kind: 'image', altField: 'name', size: 20 },
  },
  { id: 'trend', header: 'Trend', width: 130, cell: { kind: 'sparkline' } },
  {
    id: 'note',
    header: 'Action',
    width: 110,
    cell: { kind: 'button', label: 'Open', action: 'open-note' },
  },
];

async function mountRows(
  count = 20,
  props: Record<string, unknown> = {},
  overrides: Record<string, Partial<AeGridColumn>> = {},
) {
  const data = makeRows(count);
  const grid = await mount(
    {
      columns: columns.map((column) => ({ ...column, ...overrides[column.id as string] })),
      data,
      rowId: 'id',
      ...props,
    },
    { width: 1000, height: 400 },
  );
  return { grid, data };
}

const widget = (grid: AeGrid, rowIndex: number, columnId: string) =>
  grid.getCellElement(rowIndex, columnId)?.querySelector<HTMLElement>('.cell-widget') ?? null;
const hasWidget = (grid: AeGrid, rowIndex: number, columnId: string) =>
  widget(grid, rowIndex, columnId) !== null;
const cellText = (grid: AeGrid, rowIndex: number, columnId: string) =>
  grid.getCellElement(rowIndex, columnId)?.textContent ?? '';

function actions(grid: AeGrid): AeGridCellActionEventDetail[] {
  const seen: AeGridCellActionEventDetail[] = [];
  grid.addEventListener('ae-grid-cell-action', (event) =>
    seen.push((event as CustomEvent<AeGridCellActionEventDetail>).detail),
  );
  return seen;
}

/** Count link clicks and keep the test page where it is. */
function linkClicks(grid: AeGrid): string[] {
  const seen: string[] = [];
  root(grid).addEventListener(
    'click',
    (event) => {
      const link = (event.target as Element).closest('a');
      if (!link) return;
      event.preventDefault();
      seen.push(link.href);
    },
    true,
  );
  return seen;
}

function copyEvent(grid: AeGrid) {
  const data = new DataTransfer();
  const event = new ClipboardEvent('copy', {
    clipboardData: data,
    bubbles: true,
    composed: true,
    cancelable: true,
  });
  (root(grid).activeElement as HTMLElement).dispatchEvent(event);
  return {
    text: data.getData('text/plain'),
    html: data.getData('text/html'),
  };
}

describe('ae-grid cell renderers', () => {
  describe('link', () => {
    it('renders a safe link whose text is the cell text', async () => {
      const { grid, data } = await mountRows();
      const link = widget(grid, 2, 'name') as HTMLAnchorElement;
      expect(link.tagName).to.equal('A');
      expect(link.getAttribute('part')).to.equal('cell-link');
      expect(link.href).to.equal(data[2].url);
      expect(link.rel).to.equal('noopener noreferrer');
      expect(link.target).to.equal('_blank');
      expect(link.tabIndex).to.equal(-1);
      expect(link.textContent).to.equal(data[2].name);
      // The cell reads as before: one text, no duplicate.
      expect(cellText(grid, 2, 'name')).to.equal(data[2].name);
    });

    it('builds addresses from a template with encoded values', async () => {
      const { grid, data } = await mountRows(
        5,
        {},
        {
          name: {
            cell: { kind: 'link', hrefTemplate: 'https://example.com/u/{id}?q={name}&s={status}' },
          },
        },
      );
      data[1].name = 'A&B / "c" ?x=1#y';
      grid.data = [...data];
      await grid.whenIdle();
      const link = widget(grid, 1, 'name') as HTMLAnchorElement;
      expect(link.href).to.equal(
        `https://example.com/u/r1?q=${encodeURIComponent(data[1].name)}&s=${data[1].status}`,
      );
      expect(link.hasAttribute('target')).to.equal(false);
      expect(link.textContent).to.equal(data[1].name);
    });

    it('links only http, https and mailto; anything else stays text', async () => {
      const cases: Array<[string, boolean]> = [
        ['https://example.com/a', true],
        ['http://example.com/a', true],
        ['mailto:someone@example.com', true],
        ['/relative/path', true],
        ['javascript:alert(1)', false],
        ['  JaVaScRiPt:alert(1)', false],
        ['java\tscript:alert(1)', false],
        ['data:text/html,<script>alert(1)</script>', false],
        ['vbscript:msgbox(1)', false],
        ['file:///etc/passwd', false],
        ['blob:https://example.com/x', false],
        [`https://example.com/${'a'.repeat(3000)}`, false],
        ['', false],
      ];
      const data = cases.map(([url], index) => ({ id: `r${index}`, site: url }));
      const grid = await mount({
        columns: [{ id: 'site', width: 400, cell: { kind: 'link' } }],
        data,
        rowId: 'id',
      });
      cases.forEach(([url, linked], index) => {
        const link = widget(grid, index, 'site') as HTMLAnchorElement | null;
        expect(link !== null, url.slice(0, 40)).to.equal(linked);
        if (link) expect(['http:', 'https:', 'mailto:']).to.include(new URL(link.href).protocol);
        // Refused or not, the value is shown as text.
        expect(cellText(grid, index, 'site')).to.equal(
          url.length > 2000 ? cellText(grid, index, 'site') : url,
        );
      });
      expect(root(grid).querySelector('script')).to.equal(null);
    });

    it('follows the link with Enter on the cell', async () => {
      const { grid, data } = await mountRows();
      const clicks = linkClicks(grid);
      grid.focusCell(3, 'name');
      expect(press(grid, 'Enter')).to.equal(false);
      expect(clicks).to.deep.equal([data[3].url]);
      // Space is not a link key.
      press(grid, ' ');
      expect(clicks.length).to.equal(1);
      // Focus stays on the cell.
      expect(root(grid).activeElement === grid.getCellElement(3, 'name')).to.equal(true);
    });
  });

  describe('badge', () => {
    it('shows the text in a pill with the tone of its value', async () => {
      const { grid } = await mountRows();
      const expected = ['info', 'positive', 'negative', 'muted'];
      for (let r = 0; r < 4; r++) {
        const badge = widget(grid, r, 'status') as HTMLElement;
        expect(badge.getAttribute('part')).to.equal('cell-badge');
        expect(badge.textContent).to.equal(STATUSES[r]);
        expect(badge.getAttribute('data-tone')).to.equal(expected[r]);
        expect(cellText(grid, r, 'status')).to.equal(STATUSES[r]);
      }
    });

    it('has no pill for an empty value and shows markup as text', async () => {
      const { grid, data } = await mountRows(4);
      data[0].status = '';
      data[1].status = '<img src=x onerror=alert(1)>';
      grid.data = [...data];
      await grid.whenIdle();
      expect(hasWidget(grid, 0, 'status')).to.equal(false);
      expect((widget(grid, 1, 'status') as HTMLElement).textContent).to.equal(data[1].status);
      expect(root(grid).querySelector('[part="body"] img[src="x"]')).to.equal(null);
      expect((widget(grid, 1, 'status') as HTMLElement).hasAttribute('data-tone')).to.equal(true);
    });
  });

  describe('progress', () => {
    it('is a progressbar with the value, the range and a name', async () => {
      const { grid, data } = await mountRows();
      for (const r of [0, 1, 5]) {
        const bar = widget(grid, r, 'pct') as HTMLElement;
        expect(bar.getAttribute('role')).to.equal('progressbar');
        expect(bar.getAttribute('aria-valuemin')).to.equal('0');
        expect(bar.getAttribute('aria-valuemax')).to.equal('100');
        expect(bar.getAttribute('aria-valuenow')).to.equal(String(data[r].pct));
        expect(bar.getAttribute('aria-label')).to.equal('Done');
        expect(bar.getAttribute('aria-valuetext')).to.equal(String(data[r].pct));
        const fill = bar.querySelector('[part="cell-progress-bar"]') as HTMLElement;
        expect(fill.style.width).to.equal(`${data[r].pct}%`);
        const track = bar.querySelector('[part="cell-progress-track"]') as HTMLElement;
        const share = fill.getBoundingClientRect().width / (track.clientWidth || 1);
        expect(Math.abs(share - (data[r].pct as number) / 100)).to.be.lessThan(0.03);
        expect(cellText(grid, r, 'pct')).to.equal(String(data[r].pct));
      }
    });

    it('clamps to min and max and leaves values that are not numbers as text', async () => {
      const { grid, data } = await mountRows(
        6,
        {},
        { pct: { cell: { kind: 'progress', min: 10, max: 60 } } },
      );
      data[0].pct = 5;
      data[1].pct = 600;
      data[2].pct = 35;
      data[3].pct = null;
      grid.data = [...data];
      await grid.whenIdle();
      const now = (r: number) =>
        (widget(grid, r, 'pct') as HTMLElement).getAttribute('aria-valuenow');
      const width = (r: number) =>
        ((widget(grid, r, 'pct') as HTMLElement).querySelector('.cell-progress-bar') as HTMLElement)
          .style.width;
      expect([now(0), now(1), now(2)]).to.deep.equal(['10', '60', '35']);
      expect([width(0), width(1), width(2)]).to.deep.equal(['0%', '100%', '50%']);
      expect(hasWidget(grid, 3, 'pct')).to.equal(false);
      expect(cellText(grid, 3, 'pct')).to.equal('');
    });
  });

  describe('rating and boolean', () => {
    it('shows stars with a text alternative', async () => {
      const { grid, data } = await mountRows();
      for (let r = 0; r < 6; r++) {
        const stars = widget(grid, r, 'stars') as HTMLElement;
        const n = data[r].stars as number;
        expect(stars.getAttribute('role')).to.equal('img');
        expect(stars.getAttribute('aria-label')).to.equal(`${n} of 5`);
        expect(stars.textContent).to.equal(
          '★'.repeat(Math.min(5, n)) + '☆'.repeat(5 - Math.min(5, n)),
        );
      }
    });

    it('shows a mark for true and false, named Yes and No or by the column format', async () => {
      const { grid } = await mountRows();
      // Row 0 is null, row 1 true, row 2 false.
      expect(hasWidget(grid, 0, 'active')).to.equal(false);
      const yes = widget(grid, 1, 'active') as HTMLElement;
      const no = widget(grid, 2, 'active') as HTMLElement;
      expect([
        yes.getAttribute('role'),
        yes.getAttribute('aria-label'),
        yes.textContent,
      ]).to.deep.equal(['img', 'Yes', '✓']);
      expect([no.getAttribute('aria-label'), no.textContent]).to.deep.equal(['No', '✗']);

      const named = await mountRows(
        4,
        { messages: { cellYes: 'Ja' } },
        { active: { format: { kind: 'boolean', trueText: 'Active', falseText: 'Retired' } } },
      );
      expect((widget(named.grid, 1, 'active') as HTMLElement).getAttribute('aria-label')).to.equal(
        'Active',
      );
      expect((widget(named.grid, 2, 'active') as HTMLElement).getAttribute('aria-label')).to.equal(
        'Retired',
      );
      // Names follow `messages` and `locale` when they change later.
      const { grid: live } = await mountRows(8, { locale: 'en-US' });
      const name = (r: number, id: string) =>
        (widget(live, r, id) as HTMLElement).getAttribute('aria-label');
      expect(name(3, 'stars')).to.equal('3 of 5');
      live.messages = {
        cellRating: '{value} von {max}',
        cellNo: 'Nein',
        cellSparkline: 'Verlauf, {count} Werte, zuletzt {last}',
      };
      await live.whenIdle();
      expect(name(3, 'stars')).to.equal('3 von 5');
      expect(name(2, 'active')).to.equal('Nein');
      expect(name(3, 'trend')).to.equal('Verlauf, 4 Werte, zuletzt 8');
      live.data = [{ id: 'x', stars: 2, trend: [1000.5, 2] }];
      live.locale = 'de-DE';
      live.messages = { cellSparkline: 'max {max}' };
      await live.whenIdle();
      expect(name(0, 'trend')).to.equal('max 1.000,5');
      const translated = await mountRows(4, { messages: { cellYes: 'Ja', cellNo: 'Nein' } });
      expect(
        (widget(translated.grid, 1, 'active') as HTMLElement).getAttribute('aria-label'),
      ).to.equal('Ja');
    });
  });

  describe('image', () => {
    it('shows a fixed-size image with its text alternative', async () => {
      const { grid, data } = await mountRows();
      const img = widget(grid, 1, 'avatar') as HTMLImageElement;
      expect(img.tagName).to.equal('IMG');
      expect(img.getAttribute('src')).to.equal(PNG);
      expect(img.alt).to.equal(data[1].name);
      expect([img.width, img.height]).to.deep.equal([20, 20]);
      expect(Math.round(img.getBoundingClientRect().width)).to.equal(20);
      expect(img.referrerPolicy).to.equal('no-referrer');
    });

    it('loads only http, https and small bitmap data URLs', async () => {
      const big = `data:image/png;base64,${'A'.repeat(40_000)}`;
      const cases: Array<[string, boolean]> = [
        [PNG, true],
        // Served (as a 404) by the test runner itself: nothing leaves the machine.
        [`${location.origin}/missing-image.png`, true],
        ['data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=', false],
        ['data:image/svg+xml,<svg onload=alert(1)>', false],
        ['data:text/html;base64,PHNjcmlwdD4=', false],
        ['data:image/png,notbase64', false],
        [big, false],
        ['javascript:alert(1)', false],
        ['blob:https://example.com/1', false],
      ];
      const data = cases.map(([src], index) => ({
        id: `r${index}`,
        pic: src,
        label: `Pic ${index}`,
      }));
      const grid = await mount({
        columns: [
          { id: 'label', width: 100 },
          {
            id: 'shot',
            field: 'label',
            width: 120,
            cell: { kind: 'image', srcField: 'pic', size: 500 },
          },
        ],
        data,
        rowId: 'id',
      });
      cases.forEach(([src, loaded], index) => {
        const img = widget(grid, index, 'shot') as HTMLImageElement | null;
        expect(img !== null, src.slice(0, 40)).to.equal(loaded);
        // Refused: the cell shows its text instead.
        if (!img) expect(cellText(grid, index, 'shot')).to.equal(`Pic ${index}`);
      });
      // `size` is clamped.
      expect((widget(grid, 0, 'shot') as HTMLImageElement).getAttribute('width')).to.equal('96');
    });
  });

  describe('sparkline', () => {
    const summary = (values: number[]) =>
      `Trend of ${values.length} values: lowest ${Math.min(...values).toLocaleString('en-US', { maximumFractionDigits: 2 })}, highest ${Math.max(...values).toLocaleString('en-US', { maximumFractionDigits: 2 })}, latest ${values[values.length - 1].toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

    it('draws the numbers as inline SVG with a text alternative', async () => {
      const { grid, data } = await mountRows(20, { locale: 'en-US' });
      const svg = widget(grid, 4, 'trend') as unknown as SVGSVGElement;
      expect(svg.namespaceURI).to.equal('http://www.w3.org/2000/svg');
      expect(svg.getAttribute('role')).to.equal('img');
      expect(svg.getAttribute('aria-label')).to.equal(summary(data[4].trend as number[]));
      const paths = svg.querySelectorAll('path');
      expect(paths.length).to.equal(1);
      const d = paths[0].getAttribute('d') as string;
      // One move and three lines for four points, inside the view box.
      expect(d.match(/[ML]/g)?.join('')).to.equal('MLLL');
      const numbers = d.match(/-?\d+(\.\d+)?/g)!.map(Number);
      expect(Math.min(...numbers)).to.be.at.least(0);
      expect(Math.max(...numbers)).to.be.at.most(100);
      expect(svg.getBoundingClientRect().width).to.be.greaterThan(20);
      // Copies get the numbers.
      expect(cellText(grid, 4, 'trend')).to.equal('');
      grid.focusCell(4, 'trend');
      expect(copyEvent(grid).text).to.equal((data[4].trend as number[]).join(', '));
    });

    it('reads delimited text, drops what is not a number, and draws bars and areas', async () => {
      const { grid, data } = await mountRows(
        6,
        { locale: 'en-US' },
        { trend: { cell: { kind: 'sparkline', variant: 'bar' } } },
      );
      data[0].trend = '3; 1.5 | -2,x, 8';
      data[1].trend = 'no numbers here';
      data[2].trend = null;
      data[3].trend = Array.from({ length: 500 }, (_, i) => i);
      data[4].trend = [7];
      grid.data = [...data];
      await grid.whenIdle();
      const label = (r: number) =>
        (widget(grid, r, 'trend') as HTMLElement).getAttribute('aria-label');
      expect(label(0)).to.equal(summary([3, 1.5, -2, 8]));
      const bars = (widget(grid, 0, 'trend') as HTMLElement)
        .querySelector('path')!
        .getAttribute('d')!;
      expect(bars.match(/M/g)!.length).to.equal(4);
      expect(bars.match(/z/g)!.length).to.equal(4);
      expect(hasWidget(grid, 1, 'trend')).to.equal(false);
      expect(cellText(grid, 1, 'trend')).to.equal('no numbers here');
      expect(hasWidget(grid, 2, 'trend')).to.equal(false);
      // 200 points at most.
      expect(label(3)).to.equal(summary(Array.from({ length: 200 }, (_, i) => i)));
      expect(label(4)).to.equal('Trend of 1 value: 7');
      expect(
        (widget(grid, 0, 'trend') as HTMLElement).classList.contains('cell-sparkline-bar'),
      ).to.equal(true);

      grid.columns = columns.map((column) =>
        column.id === 'trend'
          ? { ...column, cell: { kind: 'sparkline', variant: 'area' } }
          : column,
      ) as AeGridColumn[];
      await grid.whenIdle();
      const area = (widget(grid, 0, 'trend') as HTMLElement)
        .querySelector('path')!
        .getAttribute('d')!;
      expect(area.endsWith('z')).to.equal(true);
      expect(root(grid).querySelectorAll('.cell-sparkline-bar').length).to.equal(0);
    });
  });

  describe('button', () => {
    it('fires ae-grid-cell-action on a click, and on Enter or Space on the cell', async () => {
      const { grid } = await mountRows();
      const seen = actions(grid);
      const button = widget(grid, 2, 'note') as HTMLButtonElement;
      expect(button.tagName).to.equal('BUTTON');
      expect(button.type).to.equal('button');
      expect(button.textContent).to.equal('Open');
      expect(button.tabIndex).to.equal(-1);
      button.click();
      expect(seen).to.deep.equal([{ rowId: 'r2', columnId: 'note', action: 'open-note' }]);
      grid.focusCell(5, 'note');
      expect(press(grid, 'Enter')).to.equal(false);
      expect(press(grid, ' ')).to.equal(false);
      expect(seen.slice(1)).to.deep.equal([
        { rowId: 'r5', columnId: 'note', action: 'open-note' },
        { rowId: 'r5', columnId: 'note', action: 'open-note' },
      ]);
      // The cell keeps the focus, so the arrow keys go on working.
      expect(root(grid).activeElement === grid.getCellElement(5, 'note')).to.equal(true);
      press(grid, 'ArrowDown');
      expect(grid.activeCell?.rowIndex).to.equal(6);
      // Modified keys are not the button's.
      press(grid, 'Enter', { ctrlKey: true });
      expect(seen.length).to.equal(3);
    });

    it('labels the button with the cell text by default and names the column as the action', async () => {
      const { grid, data } = await mountRows(5, {}, { note: { cell: { kind: 'button' } } });
      const seen = actions(grid);
      const button = widget(grid, 1, 'note') as HTMLButtonElement;
      expect(button.textContent).to.equal(data[1].note);
      button.click();
      expect(seen).to.deep.equal([{ rowId: 'r1', columnId: 'note', action: 'note' }]);
    });

    // Changed by the wave-3 integration. The slice left Space on a button cell to row selection
    // when rows can be selected; the decision (APG grid, cells with one widget) is that Space
    // and Enter both press the button, and the row is selected from any other cell of it.
    it('presses with Space and Enter also where rows can be selected', async () => {
      const { grid } = await mountRows(8, { selectionMode: 'multiple' });
      const seen = actions(grid);
      grid.focusCell(1, 'note');
      expect(press(grid, ' ')).to.equal(false);
      expect(grid.selectedRowIds).to.deep.equal([]);
      expect(seen.length).to.equal(1);
      press(grid, 'Enter');
      expect(seen.length).to.equal(2);
      // Space on another cell of the row still selects it; a link cell has no Space of its own.
      grid.focusCell(1, 'name');
      press(grid, ' ');
      expect(grid.selectedRowIds).to.deep.equal(['r1']);
      expect(seen.length).to.equal(2);
    });
  });

  describe('with the rest of the grid', () => {
    it('sorts, filters, copies and exports the values, not the widgets', async () => {
      const { grid, data } = await mountRows(12, { locale: 'en-US' });
      grid.sort = [{ column: 'pct', direction: 'desc' }];
      await grid.whenIdle();
      const sorted = [...data].sort((a, b) => (b.pct as number) - (a.pct as number));
      for (let r = 0; r < 5; r++) {
        expect((widget(grid, r, 'pct') as HTMLElement).getAttribute('aria-valuenow')).to.equal(
          String(sorted[r].pct),
        );
        expect((widget(grid, r, 'name') as HTMLAnchorElement).href).to.equal(sorted[r].url);
      }
      grid.ranges = [{ startRow: 0, endRow: 2, startColumn: 'name', endColumn: 'note' }] as never;
      grid.focusCell(0, 'name');
      await grid.whenIdle();
      const { text, html } = copyEvent(grid);
      const expected = sorted
        .slice(0, 3)
        .map((row) =>
          [
            row.name,
            row.status,
            String(row.pct),
            String(row.stars),
            row.active === null ? '' : String(row.active),
            row.avatar,
            (row.trend as number[]).join(', '),
            row.note,
          ].join('\t'),
        )
        .join('\n');
      expect(text).to.equal(expected);
      const table = new DOMParser().parseFromString(html, 'text/html').querySelector('table')!;
      expect(table.querySelector('a, img, svg, button')).to.equal(null);
      expect(table.rows[0].cells[0].textContent).to.equal(sorted[0].name);

      const csv = await (await grid.exportCsv()).text();
      const lines = csv.trim().split('\r\n');
      expect(lines.length).to.equal(13);
      expect(
        lines[1].startsWith(`${sorted[0].id},${sorted[0].name},${sorted[0].status},`),
      ).to.equal(true);
      expect(csv).to.not.contain('★');

      grid.filters = { status: { kind: 'set', values: ['closed'] } } as never;
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(data.filter((row) => row.status === 'closed').length);
      expect((widget(grid, 0, 'status') as HTMLElement).textContent).to.equal('closed');
    });

    it('keeps conditional tones, tooltips and the pending mark of batch editing', async () => {
      const { grid, data } = await mountRows(
        10,
        { editMode: 'apply', editBatch: true },
        {
          pct: {
            editable: true,
            cell: { kind: 'progress' },
            conditional: [{ when: { op: 'gte', value: 50 }, tone: 'positive' }],
          },
          name: { width: 70, tooltip: true, cell: { kind: 'link', hrefField: 'url' } },
        },
      );
      const high = data.findIndex((row) => (row.pct as number) >= 50);
      const low = data.findIndex((row) => (row.pct as number) < 50);
      expect(grid.getCellElement(high, 'pct')!.getAttribute('data-tone')).to.equal('positive');
      expect(grid.getCellElement(low, 'pct')!.hasAttribute('data-tone')).to.equal(false);
      expect(hasWidget(grid, high, 'pct')).to.equal(true);

      // A staged value is what the widget shows; the editor opens over it.
      grid.startEditing(low, 'pct');
      const input = root(grid).querySelector('[part="editor-input"]') as HTMLInputElement;
      input.value = '88';
      input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      press(grid, 'Enter');
      await grid.whenIdle();
      expect(data[low].pct).to.be.lessThan(50);
      expect((widget(grid, low, 'pct') as HTMLElement).getAttribute('aria-valuenow')).to.equal(
        '88',
      );
      expect(grid.getCellElement(low, 'pct')!.hasAttribute('data-pending')).to.equal(true);
      expect(grid.getCellElement(low, 'pct')!.getAttribute('data-tone')).to.equal('positive');
      grid.discardEdits();
      await grid.whenIdle();
      expect((widget(grid, low, 'pct') as HTMLElement).getAttribute('aria-valuenow')).to.equal(
        String(data[low].pct),
      );

      // The truncated link has the tooltip of its text.
      grid.focusCell(2, 'name');
      await new Promise((resolve) => setTimeout(resolve, 700));
      const tip = root(grid).querySelector('[role="tooltip"]') as HTMLElement;
      expect(tip.textContent).to.equal(data[2].name);
      expect(hasWidget(grid, 2, 'name')).to.equal(true);
      press(grid, 'Escape');
    });

    it('fills and pastes values under widgets', async () => {
      const { grid, data } = await mountRows(
        10,
        { editMode: 'apply', fillHandle: true },
        { stars: { editable: true, cell: { kind: 'rating' } } },
      );
      grid.ranges = [{ startRow: 0, endRow: 3, startColumn: 'stars', endColumn: 'stars' }] as never;
      grid.focusCell(0, 'stars');
      await grid.whenIdle();
      press(grid, 'd', { ctrlKey: true });
      await grid.whenIdle();
      expect(data.slice(0, 4).map((row) => row.stars)).to.deep.equal([0, 0, 0, 0]);
      grid.ranges = [];
      grid.focusCell(1, 'stars');
      grid.paste('4');
      await grid.whenIdle();
      expect(data[1].stars).to.equal(4);
      expect((widget(grid, 1, 'stars') as HTMLElement).getAttribute('aria-label')).to.equal(
        '4 of 5',
      );
      expect((widget(grid, 2, 'stars') as HTMLElement).getAttribute('aria-label')).to.equal(
        '0 of 5',
      );
    });

    it('guards text that looks like a formula in copies and CSV, whatever shows it', async () => {
      const data = [
        { id: 'a', site: '=HYPERLINK(A1)', tag: '+tag', go: '-go', on: true, nums: '-1,2,3' },
        { id: 'b', site: '@handle', tag: '=1+1', go: '@go', on: false, nums: '=4;5' },
      ];
      const grid = await mount({
        columns: [
          {
            id: 'site',
            width: 150,
            cell: { kind: 'link', hrefTemplate: 'https://example.com/{id}' },
          },
          { id: 'tag', width: 100, cell: { kind: 'badge' } },
          { id: 'go', width: 100, cell: { kind: 'button' } },
          {
            id: 'on',
            type: 'boolean',
            width: 100,
            format: { kind: 'boolean', trueText: '=YES()', falseText: '-no' },
            cell: { kind: 'boolean' },
          },
          { id: 'nums', width: 120, cell: { kind: 'sparkline' } },
        ],
        data,
        rowId: 'id',
        clipboardOptions: { guardFormulas: true },
      });
      expect(hasWidget(grid, 0, 'site')).to.equal(true);
      expect(hasWidget(grid, 0, 'nums')).to.equal(true);
      grid.ranges = [{ startRow: 0, endRow: 1, startColumn: 'site', endColumn: 'nums' }] as never;
      grid.focusCell(0, 'site');
      await grid.whenIdle();
      const { text, html } = copyEvent(grid);
      const expected = [
        [`'=HYPERLINK(A1)`, `'+tag`, `'-go`, `'=YES()`, `'-1,2,3`],
        [`'@handle`, `'=1+1`, `'@go`, `'-no`, `'=4;5`],
      ];
      expect(text.split('\n').map((line) => line.split('\t'))).to.deep.equal(expected);
      const table = new DOMParser().parseFromString(html, 'text/html').querySelector('table')!;
      expect([...table.rows].map((row) => [...row.cells].map((c) => c.textContent))).to.deep.equal(
        expected,
      );
      const csv = await (await grid.exportCsv({ headers: false } as never)).text();
      const first = csv.split('\r\n')[0];
      // CSV writes raw values by default: a boolean is `true`, which is not text.
      expect(first).to.equal(`'=HYPERLINK(A1),'+tag,'-go,true,"'-1,2,3"`);
      const shown = await (
        await grid.exportCsv({ headers: false, values: 'formatted' } as never)
      ).text();
      expect(shown.split('\r\n')[0]).to.equal(`'=HYPERLINK(A1),'+tag,'-go,'=YES(),"'-1,2,3"`);
      // Plain true and false are not text.
      grid.columns = [{ id: 'on', type: 'boolean', cell: { kind: 'boolean' } }];
      await grid.whenIdle();
      grid.ranges = [];
      grid.focusCell(0, 'on');
      expect(copyEvent(grid).text).to.equal('true');
    });

    it('is accessible with every renderer, in right-to-left too', async () => {
      const { grid } = await mountRows(12);
      await expect(grid).to.be.accessible();
      grid.dir = 'rtl';
      await grid.whenIdle();
      expect(hasWidget(grid, 1, 'pct')).to.equal(true);
      await expect(grid).to.be.accessible();
    });

    it('works again after the grid is removed and inserted', async () => {
      const { grid, data } = await mountRows();
      const seen = actions(grid);
      const clicks = linkClicks(grid);
      (widget(grid, 0, 'note') as HTMLElement).click();
      const parent = grid.parentElement as HTMLElement;
      grid.remove();
      parent.append(grid);
      await grid.whenIdle();
      expect(hasWidget(grid, 0, 'pct')).to.equal(true);
      (widget(grid, 1, 'note') as HTMLElement).click();
      grid.focusCell(2, 'note');
      press(grid, 'Enter');
      grid.focusCell(2, 'name');
      press(grid, 'Enter');
      expect(seen.map((detail) => detail.rowId)).to.deep.equal(['r0', 'r1', 'r2']);
      expect(clicks).to.deep.equal([data[2].url]);
    });
  });

  describe('robustness', () => {
    it('ignores hostile cell JSON and never throws on odd values', async () => {
      const hostile: unknown[] = [
        'badge',
        7,
        [],
        { kind: 'evil' },
        { kind: 'badge', toneMap: ['x'], tone: 'loud' },
        { kind: 'progress', min: 'a', max: -5 },
        { kind: 'rating', max: 1e9 },
        { kind: 'image', srcField: {}, size: 'big' },
        { kind: 'sparkline', variant: 'pie' },
        { kind: 'button', label: 5, action: 'x'.repeat(500) },
        { kind: 'link', hrefTemplate: 7, target: 'evil' },
        { kind: 'custom' },
        { kind: 'text' },
      ];
      const odd: unknown[] = [
        null,
        undefined,
        {},
        [],
        [[1]],
        () => 1,
        NaN,
        Infinity,
        -0,
        'x',
        1e308,
        new Date(NaN),
      ];
      const cols = hostile.map((spec, index) => ({
        id: `c${index}`,
        field: 'v',
        width: 90,
        cell: spec,
      }));
      const grid = await mount(
        { columns: cols as never, data: odd.map((v, index) => ({ id: index, v })), rowId: 'id' },
        { width: 1300, height: 420 },
      );
      expect(grid.rowCount).to.equal(odd.length);
      // The rating column was clamped to ten stars; a number (row 8 is -0) shows them.
      expect(hasWidget(grid, 6, 'c6')).to.equal(false);
      const stars = widget(grid, 8, 'c6') as HTMLElement;
      expect(stars.textContent!.length).to.equal(10);
      // The button's action was cut to 64 characters.
      const seen = actions(grid);
      (widget(grid, 9, 'c9') as HTMLElement).click();
      expect(seen[0].action.length).to.equal(64);
      expect(root(grid).querySelector('script')).to.equal(null);
      await scrollTo(grid, 100);
    });

    it('runs registered renderers only when the grid allows custom cells', async () => {
      const calls: string[] = [];
      expect(
        AeGridClass.registerCellRenderer('initials', ({ element, text, rowId }) => {
          calls.push(String(rowId));
          element.textContent = text
            .split(' ')
            .map((word) => word[0])
            .join('');
        }),
      ).to.equal(true);
      AeGridClass.registerCellRenderer('broken', () => {
        throw new Error('boom');
      });
      const cols: AeGridColumn[] = [
        { id: 'name', width: 120, cell: { kind: 'custom', name: 'initials' } },
        { id: 'status', width: 120, cell: { kind: 'custom', name: 'broken' } },
        { id: 'note', width: 120, cell: { kind: 'custom', name: 'unknown' } },
      ];
      const data = makeRows(5);
      const grid = await mount({ columns: cols, data, rowId: 'id' });
      // Off by default: data alone runs no code.
      expect(calls.length).to.equal(0);
      expect(cellText(grid, 0, 'name')).to.equal('Person 0');
      expect(grid.allowCustomCells).to.equal(false);
      (grid as unknown as { allowCustomCells: unknown }).allowCustomCells = 'true';
      expect(grid.allowCustomCells).to.equal(false);
      grid.allowCustomCells = true;
      await grid.whenIdle();
      expect(calls.length).to.be.greaterThan(0);
      expect((widget(grid, 1, 'name') as HTMLElement).textContent).to.equal('P1');
      expect((widget(grid, 1, 'name') as HTMLElement).getAttribute('part')).to.equal('cell-custom');
      // A renderer that throws, or is not registered, leaves the text.
      expect(cellText(grid, 1, 'status')).to.equal(data[1].status);
      expect(cellText(grid, 1, 'note')).to.equal(data[1].note);
      // Copies still get the value.
      grid.focusCell(1, 'name');
      expect(copyEvent(grid).text).to.equal('Person 1');
      // Hostile registrations.
      const register = AeGridClass.registerCellRenderer as (...args: unknown[]) => boolean;
      expect(register('', () => {})).to.equal(false);
      expect(register(5, () => {})).to.equal(false);
      expect(register('x', 'not a function')).to.equal(false);
      expect(register('initials', null)).to.equal(true);
      AeGridClass.registerCellRenderer('broken', null);
      grid.data = [...data];
      await grid.whenIdle();
      expect(cellText(grid, 1, 'name')).to.equal('Person 1');
    });
  });

  describe('recycling', () => {
    it('reuses the widgets of recycled rows: no node is created by scrolling', async () => {
      const { grid, data } = await mountRows(2000);
      const count = () => root(grid).querySelectorAll('*').length;
      const sweep = async () => {
        for (let top = 0; top <= 60000; top += 3777) await scrollTo(grid, top);
        await scrollTo(grid, 0);
      };
      await sweep();
      const before = count();
      // Every element the page creates from here on is counted.
      let created = 0;
      const create = Document.prototype.createElement;
      const createNS = Document.prototype.createElementNS;
      Document.prototype.createElement = function (this: Document, ...args: unknown[]) {
        created++;
        return (create as (...a: unknown[]) => HTMLElement).apply(this, args);
      } as typeof create;
      Document.prototype.createElementNS = function (this: Document, ...args: unknown[]) {
        created++;
        return (createNS as (...a: unknown[]) => Element).apply(this, args);
      } as typeof createNS;
      try {
        await sweep();
        await sweep();
      } finally {
        Document.prototype.createElement = create;
        Document.prototype.createElementNS = createNS;
      }
      expect(created).to.equal(0);
      expect(count()).to.equal(before);
      // And they show the rows that are there now.
      await scrollTo(grid, 32 * 1000);
      const first = Number(
        root(grid).querySelector('[part="body"] [role="row"]')!.getAttribute('aria-rowindex'),
      );
      const index = first - 2 + 3;
      expect((widget(grid, index, 'name') as HTMLAnchorElement).href).to.equal(data[index].url);
      expect((widget(grid, index, 'pct') as HTMLElement).getAttribute('aria-valuenow')).to.equal(
        String(data[index].pct),
      );
    });

    it('scrolls 1,000,000 rows with renderers: bounded DOM, stable node count, right values', async function () {
      this.timeout(120000);
      const { data, columns: defs } = columnar(1_000_000, 5);
      const cells: Array<AeGridColumn['cell']> = [
        undefined,
        { kind: 'progress', max: 100000 },
        { kind: 'rating', max: 5 },
        { kind: 'badge', tone: 'info' },
        { kind: 'button', label: 'Go', action: 'go' },
      ];
      const grid = await mount(
        { columns: defs.map((column, index) => ({ ...column, cell: cells[index] })), data },
        { width: 800, height: 400 },
      );
      const count = () => root(grid).querySelectorAll('*').length;
      const total = 32 * 1_000_000;
      const sweep = async () => {
        for (let step = 0; step <= 40; step++)
          await scrollTo(grid, Math.floor((total * step) / 40));
        for (let step = 40; step >= 0; step -= 7)
          await scrollTo(grid, Math.floor((total * step) / 40));
      };
      await sweep();
      const before = count();
      expect(before).to.be.lessThan(1200);
      await sweep();
      await sweep();
      expect(count()).to.equal(before);
      expect(root(grid).querySelectorAll('[role="row"]').length).to.be.lessThan(60);

      const last = 999_999;
      grid.focusCell(last, 'c1');
      await grid.whenIdle();
      const c1 = (data.columns.c1 as Float64Array)[last];
      expect((widget(grid, last, 'c1') as HTMLElement).getAttribute('aria-valuenow')).to.equal(
        String(c1),
      );
      const seen = actions(grid);
      grid.focusCell(last, 'c4');
      press(grid, 'Enter');
      expect(seen).to.deep.equal([{ rowId: last, columnId: 'c4', action: 'go' }]);
      expect(cell(grid, last, 1)!.textContent).to.equal(String(last));
    });
  });
});
