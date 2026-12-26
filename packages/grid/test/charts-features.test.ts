import { expect } from '@open-wc/testing';
import type {
  AeGrid,
  AeGridChart,
  AeGridChartChangeEventDetail,
  AeGridChartData,
  AeGridRowsRequestEventDetail,
} from '../src/index';
import { DEFAULT_MESSAGES } from '../src/internal/messages';
import { media, pause } from './input';
import { mount, press, root } from './helpers';

// ---------------------------------------------------------------- data and reference

interface Sale {
  id: string;
  region: string;
  product: string;
  day: string;
  units: number | null;
  price: number;
  delta: number;
}

const REGIONS = ['North', 'South', 'East', 'West', 'Central'];
const PRODUCTS = ['Fig', 'Kiwi', 'Lime'];

function sales(count: number): Sale[] {
  const out: Sale[] = [];
  for (let i = 0; i < count; i++) {
    const h = Math.imul(i + 1, 2654435761) >>> 0;
    out.push({
      id: `s${i}`,
      region: REGIONS[h % 5],
      product: PRODUCTS[(h >>> 3) % 3],
      day: `2024-${String(((h >>> 5) % 12) + 1).padStart(2, '0')}-01`,
      units: h % 13 === 0 ? null : (h >>> 7) % 40,
      price: 5 + ((h >>> 9) % 95),
      delta: ((h >>> 11) % 61) - 30,
    });
  }
  return out;
}

const columns = [
  { id: 'id', header: 'ID', width: 70 },
  { id: 'region', header: 'Region', width: 100 },
  { id: 'product', header: 'Product', width: 100 },
  { id: 'day', header: 'Day', type: 'date' as const, width: 120 },
  { id: 'units', header: 'Units', type: 'number' as const, width: 90, editable: true },
  { id: 'price', header: 'Price', type: 'number' as const, width: 90, editable: true },
  { id: 'delta', header: 'Delta', type: 'number' as const, width: 90 },
];

/** Reference: sums of a column by category, in order of first appearance; empty cells skipped. */
function sums(
  rows: readonly Record<string, unknown>[],
  category: string,
  column: string,
): Map<string, number> {
  const out = new Map<string, number>();
  const seen = new Map<string, boolean>();
  for (const row of rows) {
    const key = String(row[category]);
    if (!seen.has(key)) seen.set(key, false);
    const value = row[column];
    if (typeof value !== 'number') continue;
    seen.set(key, true);
    out.set(key, (out.get(key) ?? 0) + value);
  }
  const ordered = new Map<string, number>();
  for (const [key, any] of seen) if (any) ordered.set(key, out.get(key) as number);
  return ordered;
}

const SIZE = { width: 1000, height: 640 };
const DATA = sales(400);

const panel = (grid: AeGrid, id: string) =>
  root(grid).querySelector<HTMLElement>(`.chart[data-chart-id="${id}"]`) as HTMLElement;
const panels = (grid: AeGrid) => [...root(grid).querySelectorAll<HTMLElement>('.chart')];
const svgOf = (grid: AeGrid, id: string) =>
  panel(grid, id).querySelector('svg.chart-svg') as SVGSVGElement;
const marks = (grid: AeGrid, id: string) => [
  ...svgOf(grid, id).querySelectorAll<SVGGraphicsElement>('.chart-mark'),
];
const noteOf = (grid: AeGrid, id: string) =>
  (panel(grid, id).querySelector('.chart-note') as HTMLElement).textContent ?? '';
const emptyText = (grid: AeGrid, id: string) =>
  svgOf(grid, id).querySelector('.chart-empty')?.textContent ?? '';
const live = () =>
  (document.querySelector('[data-ae-grid-announcer]') as HTMLElement | null)?.textContent ?? '';

function drawn(grid: AeGrid, id: string, data: AeGridChartData, series: string) {
  const out = new Map<string, number>();
  for (const mark of marks(grid, id)) {
    if (mark.getAttribute('data-series') !== series) continue;
    out.set(
      data.categories[Number(mark.getAttribute('data-category'))],
      Number(mark.getAttribute('data-value')),
    );
  }
  return out;
}

async function dataOf(grid: AeGrid, id: string): Promise<AeGridChartData> {
  const data = (await grid.getChartData(id)) as AeGridChartData;
  await grid.whenIdle();
  return data;
}

async function chartOf(
  props: Record<string, unknown>,
  chart: AeGridChart,
  size = SIZE,
): Promise<{ grid: AeGrid; id: string; data: AeGridChartData }> {
  const grid = await mount(props as never, size);
  const id = grid.createChart(chart) as string;
  expect(id, 'createChart() returns an id').to.be.a('string');
  const data = await dataOf(grid, id);
  return { grid, id, data };
}

function collect<T>(grid: AeGrid, name: string): T[] {
  const details: T[] = [];
  grid.addEventListener(name, (event) => details.push((event as CustomEvent<T>).detail));
  return details;
}

function warnings(): { list: string[]; restore(): void } {
  const original = console.warn;
  const list: string[] = [];
  console.warn = (...args: unknown[]) => {
    list.push(args.map(String).join(' '));
  };
  return {
    list,
    restore() {
      console.warn = original;
    },
  };
}

type Rgb = [number, number, number];
/** A computed colour as red, green and blue from 0 to 255 (`rgb(…)` or `color(srgb …)`). */
const rgb = (text: string): Rgb => {
  const parts = (text.match(/-?[\d.]+(e-?\d+)?/g) as string[]).map(Number);
  const scale = text.startsWith('color(') ? 255 : 1;
  return [parts[0] * scale, parts[1] * scale, parts[2] * scale];
};
const luminance = ([r, g, b]: Rgb) => {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};
const contrast = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(null)));

/** Eight number columns, for a chart with a series per colour. */
function wide(count: number, seriesCount: number) {
  const cols: Array<Record<string, unknown>> = [{ id: 'name', header: 'Name' }];
  for (let s = 0; s < seriesCount; s++) cols.push({ id: `v${s}`, header: `V${s}`, type: 'number' });
  const rows = [];
  for (let i = 0; i < count; i++) {
    const row: Record<string, unknown> = { name: `n${i % 4}` };
    for (let s = 0; s < seriesCount; s++) row[`v${s}`] = 1 + ((i * 7 + s * 3) % 11);
    rows.push(row);
  }
  return { cols, rows, ids: cols.slice(1).map((col) => col.id as string) };
}

describe('ae-grid charts: looks, files and other features', () => {
  describe('theme', () => {
    for (const scheme of ['light', 'dark'] as const) {
      it(`every series colour and every label can be told from the surface (${scheme})`, async () => {
        const { cols, rows, ids } = wide(12, 8);
        await media({ colorScheme: scheme });
        try {
          const grid = await mount({ columns: cols, data: rows }, SIZE);
          grid.style.colorScheme = scheme;
          const id = grid.createChart({ category: 'name', series: ids }) as string;
          await dataOf(grid, id);
          const surface = rgb(getComputedStyle(panel(grid, id)).backgroundColor);
          expect(luminance(surface) > 0.5).to.equal(scheme === 'light');
          const fills = ids.map(
            (series) =>
              getComputedStyle(
                marks(grid, id).find(
                  (mark) => mark.getAttribute('data-series') === series,
                ) as Element,
              ).fill,
          );
          // Eight different colours, each with a contrast of at least 3:1 against the surface.
          expect(new Set(fills).size).to.equal(8);
          for (const fill of fills) {
            expect(contrast(rgb(fill), surface), `${fill} on ${surface}`).to.be.at.least(3);
          }
          // Axis numbers and the legend are text: 4.5:1.
          const tick = svgOf(grid, id).querySelector('.chart-axis-value text') as SVGTextElement;
          expect(contrast(rgb(getComputedStyle(tick).fill), surface)).to.be.at.least(4.5);
          const entry = panel(grid, id).querySelector('.chart-legend button') as HTMLElement;
          expect(contrast(rgb(getComputedStyle(entry).color), surface)).to.be.at.least(4.5);
        } finally {
          await media({ colorScheme: 'light' });
        }
      });
    }

    it('series colours, the surface and the axis come from custom properties', async () => {
      const { grid, id } = await chartOf(
        { columns, data: DATA, rowId: 'id' },
        { category: 'region', series: ['units', 'price'] },
      );
      grid.style.setProperty('--ae-grid-chart-color-1', 'rgb(1, 2, 3)');
      grid.style.setProperty('--ae-grid-chart-color-2', 'rgb(200, 100, 0)');
      grid.style.setProperty('--ae-grid-chart-bg', 'rgb(250, 240, 230)');
      grid.style.setProperty('--ae-grid-chart-fg', 'rgb(10, 20, 30)');
      grid.style.setProperty('--ae-grid-chart-axis-color', 'rgb(40, 50, 60)');
      grid.style.setProperty('--ae-grid-chart-grid-color', 'rgb(70, 80, 90)');
      const fill = (series: string) =>
        getComputedStyle(
          marks(grid, id).find((mark) => mark.getAttribute('data-series') === series) as Element,
        ).fill;
      expect(fill('units')).to.equal('rgb(1, 2, 3)');
      expect(fill('price')).to.equal('rgb(200, 100, 0)');
      expect(getComputedStyle(panel(grid, id)).backgroundColor).to.equal('rgb(250, 240, 230)');
      expect(getComputedStyle(panel(grid, id)).color).to.equal('rgb(10, 20, 30)');
      const tick = svgOf(grid, id).querySelector('.chart-axis-value .chart-tick') as SVGGElement;
      expect(getComputedStyle(tick.querySelector('text') as Element).fill).to.equal(
        'rgb(40, 50, 60)',
      );
      expect(getComputedStyle(tick.querySelector('line') as Element).stroke).to.equal(
        'rgb(70, 80, 90)',
      );
      // The legend swatch is filled like the marks of its series.
      const swatch = panel(grid, id).querySelector('.chart-legend button svg rect') as SVGElement;
      expect(getComputedStyle(swatch).fill).to.equal('rgb(1, 2, 3)');
    });

    it('with forced colours every series has a pattern of its own in the system colours', async () => {
      const { cols, rows, ids } = wide(12, 6);
      await media({ forcedColors: 'active' });
      try {
        const grid = await mount({ columns: cols, data: rows }, SIZE);
        const id = grid.createChart({ category: 'name', series: ids }) as string;
        await dataOf(grid, id);
        const svg = svgOf(grid, id);
        const shapes = ids.map((series) => {
          const mark = marks(grid, id).find(
            (entry) => entry.getAttribute('data-series') === series,
          ) as SVGElement;
          const fill = mark.getAttribute('fill') as string;
          expect(fill, series).to.match(/^url\(#[\w-]+\)$/);
          const pattern = svg.querySelector(`#${fill.slice(5, -1)}`) as SVGPatternElement;
          expect(pattern.tagName.toLowerCase()).to.equal('pattern');
          // Drawn in the system colours, not in a series colour.
          const ground = pattern.querySelector('rect') as SVGElement;
          expect(ground.style.getPropertyValue('fill').toLowerCase()).to.equal('canvas');
          const lines = pattern.querySelector('path') as SVGElement;
          expect(
            lines.style.getPropertyValue('stroke').toLowerCase() === 'canvastext' ||
              lines.style.getPropertyValue('fill').toLowerCase() === 'canvastext',
          ).to.equal(true);
          expect(mark.style.getPropertyValue('stroke').toLowerCase()).to.equal('canvastext');
          return lines.getAttribute('d');
        });
        expect(new Set(shapes).size).to.equal(6);
        // The legend shows the same patterns, so an entry can be matched to its bars.
        const swatches = [
          ...panel(grid, id).querySelectorAll<SVGElement>('.chart-legend button svg rect'),
        ].map((rect) => rect.getAttribute('fill'));
        expect(swatches).to.deep.equal(
          ids.map(
            (series) =>
              (
                marks(grid, id).find(
                  (entry) => entry.getAttribute('data-series') === series,
                ) as SVGElement
              ).getAttribute('fill') as string,
          ),
        );
        // Lines differ by dashes and by the shape of their markers.
        grid.updateChart(id, { type: 'line' });
        await dataOf(grid, id);
        const dashes = [...svgOf(grid, id).querySelectorAll('.chart-line')].map(
          (line) => line.getAttribute('stroke-dasharray') ?? 'solid',
        );
        expect(new Set(dashes.slice(0, 5)).size).to.equal(5);
        const markers = ids
          .slice(0, 4)
          .map((series) =>
            (
              marks(grid, id).find(
                (entry) => entry.getAttribute('data-series') === series,
              ) as Element
            ).getAttribute('d'),
          );
        expect(new Set(markers).size).to.equal(4);
        // A pie names every slice next to it.
        grid.updateChart(id, { type: 'pie' });
        const data = await dataOf(grid, id);
        const labels = [...svgOf(grid, id).querySelectorAll('text')].map(
          (text) => text.textContent,
        );
        for (const name of data.categories) {
          expect(labels.some((label) => (label as string).startsWith(name))).to.equal(true);
        }
      } finally {
        await media({ forcedColors: 'none' });
      }
    });

    it('draws again when forced colours are switched on while the chart is shown', async () => {
      const { grid, id } = await chartOf(
        { columns, data: DATA, rowId: 'id' },
        { category: 'region', series: ['units', 'price'] },
      );
      expect(marks(grid, id)[0].getAttribute('fill')).to.equal(null);
      await media({ forcedColors: 'active' });
      try {
        for (let i = 0; i < 50 && marks(grid, id)[0].getAttribute('fill') === null; i++)
          await frame();
        expect(marks(grid, id)[0].getAttribute('fill')).to.match(/^url\(#/);
      } finally {
        await media({ forcedColors: 'none' });
      }
      for (let i = 0; i < 50 && marks(grid, id)[0].getAttribute('fill') !== null; i++)
        await frame();
      expect(marks(grid, id)[0].getAttribute('fill')).to.equal(null);
    });

    it('patterns can be asked for, and a ninth series repeats a colour with a pattern', async () => {
      const { cols, rows, ids } = wide(8, 10);
      const grid = await mount({ columns: cols, data: rows }, SIZE);
      const id = grid.createChart({ category: 'name', series: ids }) as string;
      await dataOf(grid, id);
      const fillOf = (series: string) => {
        const mark = marks(grid, id).find(
          (entry) => entry.getAttribute('data-series') === series,
        ) as SVGElement;
        return mark.getAttribute('fill') ?? mark.style.getPropertyValue('fill');
      };
      expect(fillOf('v0')).to.equal('var(--_cc1)');
      expect(fillOf('v7')).to.equal('var(--_cc8)');
      // The ninth series: the first colour again, told apart by a pattern.
      expect(fillOf('v8')).to.match(/^url\(#/);
      const pattern = svgOf(grid, id).querySelector(`#${fillOf('v8').slice(5, -1)}`) as Element;
      expect(
        (pattern.querySelector('path') as SVGElement).style.getPropertyValue('stroke'),
      ).to.equal('var(--_cc1)');
      grid.updateChart(id, { patterns: true });
      await dataOf(grid, id);
      expect(ids.every((series) => fillOf(series).startsWith('url(#'))).to.equal(true);
      expect(grid.charts[0].patterns).to.equal(true);
    });
  });

  describe('files', () => {
    it('exports an SVG that stands on its own', async () => {
      const { grid, id } = await chartOf(
        { columns, data: DATA, rowId: 'id' },
        { category: 'region', series: ['units', 'price'], title: 'Sales & <more>' },
      );
      const blob = (await grid.exportChart(id)) as Blob;
      expect(blob.type).to.equal('image/svg+xml');
      const text = await blob.text();
      const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
      expect(doc.querySelector('parsererror')).to.equal(null);
      const svg = doc.documentElement;
      expect(svg.localName).to.equal('svg');
      expect(svg.namespaceURI).to.equal('http://www.w3.org/2000/svg');
      expect(Number(svg.getAttribute('width'))).to.be.at.least(480);
      expect(svg.getAttribute('viewBox')).to.equal(
        `0 0 ${svg.getAttribute('width')} ${svg.getAttribute('height')}`,
      );
      // Nothing that depends on the page: no custom properties, scripts, links or foreign content.
      expect(text.includes('var(')).to.equal(false);
      expect(doc.querySelectorAll('script, foreignObject, image, a, use').length).to.equal(0);
      for (const el of doc.querySelectorAll('*')) {
        for (const attribute of el.attributes) {
          expect(attribute.name.startsWith('on'), attribute.name).to.equal(false);
          expect(attribute.name.includes('href'), attribute.name).to.equal(false);
        }
      }
      expect(doc.querySelector('title')?.textContent).to.equal('Sales & <more>');
      const texts = [...doc.querySelectorAll('text')].map((el) => el.textContent);
      // The title and the legend are part of the drawing.
      expect(texts).to.include('Sales & <more>');
      expect(texts).to.include('Units');
      expect(texts).to.include('Price');
      // The marks carry the same values as on screen, in resolved colours.
      const own = marks(grid, id).map((mark) => mark.getAttribute('data-value'));
      const exported = [...doc.querySelectorAll('.chart-mark')];
      expect(exported.map((mark) => mark.getAttribute('data-value'))).to.deep.equal(own);
      expect((exported[0] as SVGElement).style.getPropertyValue('fill')).to.match(/^rgb\(/);
      const ground = doc.querySelector('svg > rect') as SVGElement;
      expect(ground.getAttribute('fill')).to.match(/^rgb/);
    });

    it('exports a PNG of the same drawing', async () => {
      const { grid, id } = await chartOf(
        { columns, data: DATA, rowId: 'id' },
        { type: 'pie', category: 'region', series: ['price'] },
      );
      const svg = (await grid.exportChart(id, { format: 'svg' })) as Blob;
      const width = Number(
        new DOMParser()
          .parseFromString(await svg.text(), 'image/svg+xml')
          .documentElement.getAttribute('width'),
      );
      const blob = (await grid.exportChart(id, { format: 'png', scale: 3 })) as Blob;
      expect(blob.type).to.equal('image/png');
      const bytes = new Uint8Array(await blob.arrayBuffer());
      expect(Array.from(bytes.subarray(0, 8))).to.deep.equal([137, 80, 78, 71, 13, 10, 26, 10]);
      const bitmap = await createImageBitmap(blob);
      expect(bitmap.width).to.equal(width * 3);
      // The picture is not blank: it has more than one colour.
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext('2d') as CanvasRenderingContext2D;
      context.drawImage(bitmap, 0, 0);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      const colours = new Set<number>();
      for (let i = 0; i < pixels.length && colours.size < 4; i += 4 * 97) {
        colours.add((pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2]);
      }
      expect(colours.size).to.be.at.least(3);
    });

    it('saves under a safe file name, from the method and from the buttons', async () => {
      const { grid, id } = await chartOf(
        { columns, data: DATA, rowId: 'id' },
        { category: 'region', series: ['units'], title: 'Q3: units/region' },
      );
      const saved: string[] = [];
      const capture = (event: MouseEvent) => {
        const link = event.target as HTMLAnchorElement;
        if (!(link instanceof HTMLAnchorElement) || !link.hasAttribute('download')) return;
        saved.push(link.download);
        event.preventDefault();
      };
      document.addEventListener('click', capture, true);
      const warned = warnings();
      try {
        await grid.exportChart(id, { downloadFileName: 'report' });
        await grid.exportChart(id, { format: 'png', downloadFileName: '../../etc/pass<wd>\u0000' });
        await grid.exportChart(id, { downloadFileName: '  ' });
        await grid.exportChart(id, { downloadFileName: 'Chart.SVG' });
        expect(saved).to.deep.equal(['report.svg', 'etc pass wd.png', 'chart.svg', 'Chart.SVG']);
        // Without a name nothing is saved; a name that is not text is refused.
        await grid.exportChart(id);
        await grid.exportChart(id, { downloadFileName: 7 } as never);
        expect(saved.length).to.equal(4);
        const tools = panel(grid, id).querySelector('.chart-tools') as HTMLElement;
        const button = (label: string) =>
          [...tools.querySelectorAll('button')].find(
            (el) => el.textContent === label,
          ) as HTMLElement;
        button('SVG').click();
        for (let i = 0; i < 40 && saved.length < 5; i++) await pause(10);
        expect(saved[4]).to.equal('Q3 units region.svg');
        await pause(0);
        expect(live()).to.equal('Q3 units region.svg downloaded');
        button('PNG').click();
        for (let i = 0; i < 100 && saved.length < 6; i++) await pause(10);
        expect(saved[5]).to.equal('Q3 units region.png');
        expect(document.querySelector('a[download]') === null).to.equal(true);
      } finally {
        document.removeEventListener('click', capture, true);
        warned.restore();
      }
    });

    it('answers null for a chart that does not exist, and takes any options', async () => {
      const { grid, id } = await chartOf(
        { columns, data: DATA, rowId: 'id' },
        { category: 'region', series: ['units'] },
      );
      const warned = warnings();
      try {
        expect(await grid.exportChart('nope')).to.equal(null);
        expect(await grid.exportChart(null as never)).to.equal(null);
        expect(await grid.getChartData({} as never)).to.equal(null);
        expect(grid.focusChart(undefined as never)).to.equal(false);
        for (const options of [
          null,
          'png',
          7,
          [],
          { format: 'gif' },
          { scale: NaN },
          { scale: 1e9 },
        ]) {
          const blob = (await grid.exportChart(id, options as never)) as Blob;
          expect(blob.type).to.equal('image/svg+xml');
        }
        expect(warned.list.some((text) => text.includes('format'))).to.equal(true);
      } finally {
        warned.restore();
      }
    });
  });

  describe('context menu', () => {
    const labelOf = (el: Element) => el.querySelector('.menu-label')?.textContent ?? '';
    const menuLabels = (grid: AeGrid) => {
      const menu = root(grid).querySelector('[part~="context-menu"]') as HTMLElement;
      return [...menu.querySelectorAll<HTMLElement>('[role="menuitem"],[role="menuitemcheckbox"]')]
        .filter((el) => el.closest('[role="menu"]') === menu)
        .map(labelOf);
    };
    const item = (grid: AeGrid, label: string) =>
      [...root(grid).querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
        (el) => labelOf(el) === label,
      ) as HTMLElement;
    async function openAt(grid: AeGrid, rowIndex: number, columnId: string): Promise<void> {
      const target = grid.getCellElement(rowIndex, columnId) as HTMLElement;
      const rect = target.getBoundingClientRect();
      target.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          composed: true,
          cancelable: true,
          button: 2,
          clientX: rect.left + 6,
          clientY: rect.top + 6,
        }),
      );
      await grid.whenIdle();
    }

    it('offers charts only while charting is on', async () => {
      const grid = await mount({ columns, data: DATA, rowId: 'id', contextMenu: true }, SIZE);
      expect(grid.charting).to.equal(false);
      await openAt(grid, 2, 'units');
      expect(menuLabels(grid)).not.to.include('Chart');
      grid.closeContextMenu();
      grid.charting = true;
      await grid.whenIdle();
      expect(grid.hasAttribute('charting')).to.equal(false);
      await openAt(grid, 2, 'units');
      const labels = menuLabels(grid);
      // In front of Export, which stays the last item.
      expect(labels.slice(-2)).to.deep.equal(['Chart', 'Export']);
      item(grid, 'Chart').focus();
      press(grid, 'ArrowRight');
      await grid.whenIdle();
      const sub = root(grid).querySelector('[part~="submenu"]') as HTMLElement;
      expect([...sub.querySelectorAll('[role="menuitem"]')].map(labelOf)).to.deep.equal([
        'Columns',
        'Bars',
        'Lines',
        'Areas',
        'Pie',
        'Donut',
        'Scatter',
      ]);
    });

    it('charts the selected cell range in the chosen type', async () => {
      const grid = await mount(
        {
          columns,
          data: DATA,
          rowId: 'id',
          contextMenu: true,
          charting: true,
          cellSelection: 'range',
        },
        SIZE,
      );
      grid.ranges = [{ startRow: 5, endRow: 24, startColumn: 'product', endColumn: 'units' }];
      await grid.whenIdle();
      const changes = collect<AeGridChartChangeEventDetail>(grid, 'ae-grid-chart-change');
      await openAt(grid, 6, 'units');
      item(grid, 'Chart').focus();
      press(grid, 'ArrowRight');
      await grid.whenIdle();
      item(grid, 'Lines').click();
      await grid.whenIdle();
      expect(changes.length).to.equal(1);
      expect(changes[0].reason).to.equal('create');
      expect(changes[0].source).to.equal('user');
      const id = changes[0].chartId as string;
      expect(grid.charts).to.deep.equal([
        { id, type: 'line', rows: { start: 5, end: 24 }, category: 'product', series: ['units'] },
      ]);
      expect(live()).to.equal('Chart added');
      const data = await dataOf(grid, id);
      expect([...drawn(grid, id, data, 'units')]).to.deep.equal([
        ...sums(DATA.slice(5, 25), 'product', 'units'),
      ]);
    });

    it('says so when the selected cells hold no number column', async () => {
      const grid = await mount(
        {
          columns,
          data: DATA,
          rowId: 'id',
          contextMenu: true,
          charting: true,
          cellSelection: 'range',
        },
        SIZE,
      );
      grid.ranges = [{ startRow: 0, endRow: 3, startColumn: 'region', endColumn: 'product' }];
      await grid.whenIdle();
      await openAt(grid, 1, 'region');
      item(grid, 'Chart').focus();
      press(grid, 'ArrowRight');
      await grid.whenIdle();
      item(grid, 'Pie').click();
      await grid.whenIdle();
      expect(grid.charts).to.deep.equal([]);
      expect(live()).to.equal('Select cells of at least one number column to chart them');
    });

    it('a menu of the page can name the chart items', async () => {
      const grid = await mount(
        {
          columns,
          data: DATA,
          rowId: 'id',
          charting: true,
          contextMenu: { items: ['chartPie', 'chart'] },
        },
        SIZE,
      );
      await openAt(grid, 0, 'price');
      expect(menuLabels(grid)).to.deep.equal(['Pie', 'Chart']);
      item(grid, 'Pie').click();
      await grid.whenIdle();
      expect(grid.charts.map((chart) => chart.type)).to.deep.equal(['pie']);
    });
  });

  describe('pivot', () => {
    const pivot = {
      rows: [{ column: 'region' }],
      columns: [{ column: 'product' }],
      values: [{ column: 'units', aggregate: 'sum' as const }],
    };

    it('charts the pivot on display: a category per row, a series per value column', async () => {
      const grid = await mount(
        { columns, data: DATA, rowId: 'id', pivot },
        { width: 1100, height: 640 },
      );
      const id = grid.createChart({ type: 'column' }) as string;
      expect(grid.charts).to.deep.equal([{ id, type: 'column', source: 'pivot' }]);
      const data = await dataOf(grid, id);
      expect(data.categories).to.deep.equal([...REGIONS].sort());
      const generated = grid.getPivotColumns().filter((col) => col.id !== 'pivot:rows');
      expect(data.series.map((series) => series.id)).to.deep.equal(generated.map((col) => col.id));
      expect(data.series.length).to.equal(3);
      // Every mark is the sum of its region and product, computed from the data.
      let checked = 0;
      for (const mark of marks(grid, id)) {
        const region = data.categories[Number(mark.getAttribute('data-category'))];
        const column = generated.find((col) => col.id === mark.getAttribute('data-series'));
        const product = (column as { keys: unknown[] }).keys[0];
        const expected = DATA.filter(
          (row) => row.region === region && row.product === product,
        ).reduce((sum, row) => sum + (row.units ?? 0), 0);
        expect(Number(mark.getAttribute('data-value')), `${region} ${String(product)}`).to.equal(
          expected,
        );
        checked++;
      }
      expect(checked).to.equal(15);
      expect(panel(grid, id).querySelector('.chart-title')?.textContent).to.equal('Pivot');
      // The chart follows the filter through the pivot.
      grid.filters = { region: { kind: 'set', values: ['North', 'West'] } };
      const filtered = await dataOf(grid, id);
      expect(filtered.categories).to.deep.equal(['North', 'West']);
      expect(marks(grid, id).length).to.equal(6);
    });

    it('charts the rows that show no children: groups when collapsed, leaves when expanded', async () => {
      const grid = await mount(
        {
          columns,
          data: DATA,
          rowId: 'id',
          pivot: { rows: [{ column: 'region' }, { column: 'product' }], values: pivot.values },
        },
        { width: 1100, height: 640 },
      );
      grid.collapseAll();
      await grid.whenIdle();
      const id = grid.createChart() as string;
      let data = await dataOf(grid, id);
      expect(data.categories).to.deep.equal([...REGIONS].sort());
      const byRegion = sums(DATA, 'region', 'units');
      expect(data.series[0].values).to.deep.equal(
        data.categories.map((region) => byRegion.get(region)),
      );
      grid.expandAll();
      data = await dataOf(grid, id);
      expect(data.categories.length).to.equal(15);
      expect(data.categories[0]).to.equal('Central / Fig');
      const one = DATA.filter((row) => row.region === 'Central' && row.product === 'Fig').reduce(
        (sum, row) => sum + (row.units ?? 0),
        0,
      );
      expect(data.series[0].values[0]).to.equal(one);
      expect(marks(grid, id).length).to.equal(15);
    });

    it('a pivot chart without a pivot says so; a chart of the data works while a pivot shows', async () => {
      const grid = await mount({ columns, data: DATA, rowId: 'id' }, { width: 1100, height: 640 });
      grid.charts = [
        { id: 'p', source: 'pivot' },
        { id: 'r', source: 'range', category: 'region', series: ['price'] },
      ];
      await dataOf(grid, 'p');
      expect(emptyText(grid, 'p')).to.equal('This chart shows a pivot; no pivot is on display');
      expect(marks(grid, 'p').length).to.equal(0);
      const before = await dataOf(grid, 'r');
      grid.pivot = pivot;
      await grid.whenIdle();
      expect((await dataOf(grid, 'p')).categories.length).to.equal(5);
      const during = await dataOf(grid, 'r');
      expect([...drawn(grid, 'r', during, 'price')]).to.deep.equal([
        ...sums(DATA, 'region', 'price'),
      ]);
      expect(during.series[0].values).to.deep.equal(before.series[0].values);
      grid.pivot = null;
      await grid.whenIdle();
      await dataOf(grid, 'p');
      expect(emptyText(grid, 'p')).to.equal('This chart shows a pivot; no pivot is on display');
    });
  });

  describe('with other features', () => {
    it('grouped rows: every row that passes the filters is charted, collapsed or not', async () => {
      const grid = await mount(
        { columns, data: DATA, rowId: 'id', group: [{ column: 'product' }] },
        SIZE,
      );
      grid.collapseAll();
      await grid.whenIdle();
      expect(grid.rowCount).to.equal(3);
      const id = grid.createChart({ category: 'region', series: ['units'] }) as string;
      let data = await dataOf(grid, id);
      expect(data.rowCount).to.equal(400);
      const all = sums(DATA, 'region', 'units');
      expect(new Map(drawn(grid, id, data, 'units'))).to.deep.equal(all);
      // A range over displayed rows counts the data rows in it, not the group rows.
      grid.expandAll();
      await grid.whenIdle();
      grid.updateChart(id, { rows: { start: 0, end: 20 } });
      data = await dataOf(grid, id);
      const shown: Sale[] = [];
      for (let i = 0; i <= 20; i++) {
        const info = grid.getRow(i) as { rowId?: string; kind?: string };
        if (info.kind === undefined) shown.push(DATA.find((row) => row.id === info.rowId) as Sale);
      }
      expect(shown.length).to.equal(20);
      expect(data.rowCount).to.equal(20);
      expect(new Map(drawn(grid, id, data, 'units'))).to.deep.equal(sums(shown, 'region', 'units'));
    });

    it('tree data: the rows of the tree are charted', async () => {
      const rows = [
        { id: 'a', parent: null, kind: 'x', n: 5 },
        { id: 'b', parent: 'a', kind: 'y', n: 7 },
        { id: 'c', parent: 'a', kind: 'x', n: 11 },
        { id: 'd', parent: null, kind: 'y', n: 13 },
      ];
      const { grid, id, data } = await chartOf(
        {
          columns: [{ id: 'id' }, { id: 'kind' }, { id: 'n', type: 'number' }],
          data: rows,
          rowId: 'id',
          tree: { parentField: 'parent' },
        },
        { category: 'kind', series: ['n'] },
      );
      expect(new Map(drawn(grid, id, data, 'n'))).to.deep.equal(
        new Map([
          ['x', 16],
          ['y', 20],
        ]),
      );
    });

    it('rows a server supplies: the loaded rows are charted, and the chart says so', async () => {
      const all = sales(1000);
      const grid = await mount({ columns, rowId: 'id' }, SIZE);
      grid.addEventListener('ae-grid-rows-request', (event) => {
        const detail = (event as CustomEvent<AeGridRowsRequestEventDetail>).detail;
        grid.provideRows(detail.requestId, {
          rows: all.slice(detail.startRow, detail.endRow) as never,
          rowCount: all.length,
        });
      });
      grid.remote = { rowCount: all.length, blockSize: 100, debounce: 0 };
      await grid.whenIdle();
      await pause(40);
      await grid.whenIdle();
      const id = grid.createChart({ category: 'region', series: ['price'] }) as string;
      const data = await dataOf(grid, id);
      expect(data.partial).to.equal(true);
      expect(noteOf(grid, id)).to.equal('Only the rows that are loaded are charted');
      const loaded: Sale[] = [];
      for (let i = 0; i < all.length; i++) {
        const cellRow = grid.getRow(i) as { rowId?: string; data?: Sale } | null;
        if (cellRow && cellRow.data && cellRow.data.id) loaded.push(cellRow.data);
      }
      expect(loaded.length).to.be.within(100, 999);
      expect(data.rowCount).to.equal(loaded.length);
      expect(new Map(drawn(grid, id, data, 'price'))).to.deep.equal(
        sums(loaded, 'region', 'price'),
      );
    });

    it('batch editing: a pending change is not charted until it is committed', async () => {
      const rows = sales(50);
      const { grid, id, data } = await chartOf(
        { columns, data: rows, rowId: 'id', editMode: 'apply', editBatch: true },
        { category: 'region', series: ['price'] },
      );
      const before = [...drawn(grid, id, data, 'price')];
      expect(grid.startEditing(0, 'price')).to.equal(true);
      const input = root(grid).querySelector(
        '[part="editor"] [part="editor-input"]',
      ) as HTMLInputElement;
      input.value = '9000';
      input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      press(grid, 'Enter');
      await grid.whenIdle();
      expect(grid.pendingCount).to.equal(1);
      let after = await dataOf(grid, id);
      expect([...drawn(grid, id, after, 'price')]).to.deep.equal(before);
      grid.commitEdits();
      after = await dataOf(grid, id);
      expect(rows[0].price).to.equal(9000);
      expect(new Map(drawn(grid, id, after, 'price'))).to.deep.equal(sums(rows, 'region', 'price'));
    });

    it('follows the advanced filter and the row filter', async () => {
      const { grid, id } = await chartOf(
        { columns, data: DATA, rowId: 'id' },
        { category: 'region', series: ['price'] },
      );
      grid.advancedFilter = {
        op: 'and',
        conditions: [{ column: 'price', kind: 'number', op: 'gt', value: 50 }],
      } as never;
      let data = await dataOf(grid, id);
      const high = DATA.filter((row) => row.price > 50);
      expect(grid.rowCount).to.equal(high.length);
      expect(new Map(drawn(grid, id, data, 'price'))).to.deep.equal(sums(high, 'region', 'price'));
      grid.advancedFilter = null;
      grid.rowFilter = { mode: 'include', ids: DATA.slice(0, 25).map((row) => row.id) } as never;
      data = await dataOf(grid, id);
      expect(grid.rowCount).to.equal(25);
      expect(new Map(drawn(grid, id, data, 'price'))).to.deep.equal(
        sums(DATA.slice(0, 25), 'region', 'price'),
      );
    });

    it('charts a calculated column and a hidden column', async () => {
      const cols = [
        ...columns,
        { id: 'total', header: 'Total', type: 'number' as const, formula: '[units] * [price]' },
      ];
      const { grid, id, data } = await chartOf(
        { columns: cols, data: DATA, rowId: 'id' },
        { category: 'product', series: ['total', 'delta'] },
      );
      const totals = DATA.map((row) => ({
        product: row.product,
        total: row.units === null ? null : row.units * row.price,
      }));
      expect(new Map(drawn(grid, id, data, 'total'))).to.deep.equal(
        sums(totals, 'product', 'total'),
      );
      grid.setColumnVisible('delta', false);
      grid.setColumnVisible('product', false);
      const hidden = await dataOf(grid, id);
      expect(new Map(drawn(grid, id, hidden, 'delta'))).to.deep.equal(
        sums(DATA, 'product', 'delta'),
      );
    });

    it('labels follow the locale and the column formats', async () => {
      const cols = columns.map((col) =>
        col.id === 'price'
          ? { ...col, format: { kind: 'currency' as const, currency: 'EUR' } }
          : col,
      );
      const { grid, id, data } = await chartOf(
        { columns: cols, data: DATA, rowId: 'id', locale: 'de-DE' },
        { type: 'column', category: 'day', series: ['price'], order: 'category', table: true },
      );
      // A category is named as its cells are.
      const first = DATA.findIndex((row) => row.day === '2024-01-01');
      grid.scrollToRow(first);
      await grid.whenIdle();
      expect(data.categories[0]).to.equal(grid.getCellElement(first, 'day')?.textContent);
      // A value is written as its column writes it.
      const value = data.series[0].values[0] as number;
      const expected = new Intl.NumberFormat('de-DE', {
        style: 'currency',
        currency: 'EUR',
      }).format(value);
      expect(panel(grid, id).querySelector('tbody td')?.textContent).to.equal(expected);
      expect(marks(grid, id)[0].getAttribute('aria-label')).to.equal(
        `${data.categories[0]}, Price: ${expected}`,
      );
      grid.locale = 'en-US';
      const english = await dataOf(grid, id);
      expect(english.categories[0]).to.equal('Jan 1, 2024');
    });

    it('every text of a chart comes from the message table', async () => {
      const mark = '§';
      const marked: Record<string, string> = {};
      for (const [key, text] of Object.entries(DEFAULT_MESSAGES)) marked[key] = mark + text;
      const data = DATA.slice(0, 80).map((row, index) => ({
        ...row,
        // Data is not a message: values without letters.
        region: `${index % 4}`,
        product: `${index % 3}`,
      }));
      const cols = columns.map((col) => ({ ...col, header: `${mark}${col.header}` }));
      const grid = await mount(
        { columns: cols, data, rowId: 'id', messages: marked, charting: true, locale: 'en-US' },
        { width: 1300, height: 760 },
      );
      grid.charts = [
        { id: 'a', category: 'region', series: ['units', 'price'], table: true, maxCategories: 2 },
        { id: 'b', type: 'pie', category: 'region', series: ['delta', 'price'], placement: 'side' },
        { id: 'c', type: 'scatter', category: 'price', series: ['units'], live: false },
        { id: 'd', source: 'pivot' },
        {
          id: 'e',
          category: 'region',
          series: ['units', 'price'],
          hiddenSeries: ['units', 'price'],
        },
      ];
      for (const id of ['a', 'b', 'c', 'd', 'e']) await dataOf(grid, id);
      for (const el of root(grid).querySelectorAll<HTMLElement>('.chart-tools button')) {
        if (el.textContent === `${mark}Settings`) el.click();
      }
      grid.focusChart('a');
      const plot = panel(grid, 'a').querySelector('.chart-plot') as HTMLElement;
      plot.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      await grid.whenIdle();
      // A message, a value of the data, or a number as the locale writes it (1.2K, 45%).
      const ok = (text: string) =>
        text
          .split('\n')
          .every((line) => line.startsWith(mark) || /^[\d\s.,:()/%–-]*[KMBT]?$/.test(line));
      const bad: string[] = [];
      for (const chart of panels(grid)) {
        const walker = document.createTreeWalker(chart, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const text = (node.textContent ?? '').trim();
          if (text && !ok(text)) bad.push(`text: ${text}`);
        }
        for (const el of chart.querySelectorAll('*')) {
          for (const name of ['aria-label', 'aria-roledescription', 'title', 'placeholder']) {
            const text = el.getAttribute(name);
            if (text && !ok(text)) bad.push(`${name}: ${text}`);
          }
        }
      }
      expect(bad).to.deep.equal([]);
      expect(panels(grid).length).to.equal(5);
      // Messages assigned later relabel the charts that are there.
      grid.messages = { chartRemove: 'Weg', chartTypeColumn: 'Säulen' };
      await grid.whenIdle();
      await dataOf(grid, 'a');
      const tools = panel(grid, 'a').querySelector('.chart-tools') as HTMLElement;
      expect([...tools.querySelectorAll('button')].map((el) => el.textContent)).to.include('Weg');
      expect(tools.querySelector('option')?.textContent).to.equal('Säulen');
      expect(
        (panel(grid, 'a').querySelector('.chart-plot') as HTMLElement).getAttribute('aria-label'),
      ).to.include('Säulen');
    });

    it('a nested grid keeps its chart events to itself', async () => {
      const rows = [
        {
          id: 'a',
          name: 'A',
          items: [
            { k: 'x', n: 1 },
            { k: 'y', n: 2 },
          ],
        },
        { id: 'b', name: 'B', items: [{ k: 'x', n: 3 }] },
      ];
      const grid = await mount(
        {
          columns: [{ id: 'name' }],
          data: rows,
          rowId: 'id',
          detail: {
            kind: 'grid',
            field: 'items',
            columns: [{ id: 'k' }, { id: 'n', type: 'number' }],
          },
        },
        { width: 900, height: 700 },
      );
      const outer = collect<unknown>(grid, 'ae-grid-chart-change');
      const rendered = collect<unknown>(grid, 'ae-grid-chart-render');
      grid.setDetailExpanded('a', true);
      await grid.whenIdle();
      const nested = grid.getDetailElement('a') as AeGrid;
      await nested.whenIdle();
      const inner = collect<unknown>(nested, 'ae-grid-chart-change');
      const id = nested.createChart({ category: 'k', series: ['n'] }) as string;
      const data = (await nested.getChartData(id)) as AeGridChartData;
      expect(data.series[0].values).to.deep.equal([1, 2]);
      expect(inner.length).to.equal(1);
      expect(outer.length).to.equal(0);
      expect(rendered.length).to.equal(0);
    });
  });
});
