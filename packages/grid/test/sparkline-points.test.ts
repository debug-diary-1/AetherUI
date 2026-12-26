import { expect } from '@open-wc/testing';
import type { AeGrid } from '../src/index';
import { DEFAULT_MESSAGES } from '../src/internal/messages';
import { media } from './input';
import { mount, press, root, scrollTo } from './helpers';

const TREND = [4, -2, 7, 0, -5, 9, 3, 9, -5, 1];

function rowsOf(count: number, values: (index: number) => unknown = () => TREND) {
  return Array.from({ length: count }, (_, i) => ({
    id: `r${i}`,
    name: `Row ${i}`,
    trend: values(i),
  }));
}

const columnsWith = (cell: Record<string, unknown>) => [
  { id: 'name', header: 'Name', width: 120 },
  { id: 'trend', header: 'Trend', width: 200, cell: { kind: 'sparkline', ...cell } },
];

const SIZE = { width: 600, height: 400 };

const svgOf = (grid: AeGrid, row: number) =>
  (grid.getCellElement(row, 'trend') as HTMLElement).querySelector(
    'svg.cell-sparkline',
  ) as SVGSVGElement;
const pathOf = (grid: AeGrid, row: number, name: string) =>
  svgOf(grid, row).querySelector<SVGPathElement>(`.cell-sparkline-${name}`);
const tipOf = (grid: AeGrid) => root(grid).querySelector<HTMLElement>('.cell-sparkline-tip');
const live = () =>
  (document.querySelector('[data-ae-grid-announcer]') as HTMLElement | null)?.textContent ?? '';

/** The points of a line path: `M x yL x y…`. */
function linePoints(d: string): Array<[number, number]> {
  return [...d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((match) => [
    Number(match[1]),
    Number(match[2]),
  ]);
}
/** The dots of a marker path: `M x yh0…`. */
function dots(d: string | null | undefined): Array<[number, number]> {
  return [...(d ?? '').matchAll(/M(-?[\d.]+) (-?[\d.]+)h0/g)].map((match) => [
    Number(match[1]),
    Number(match[2]),
  ]);
}
/** The bars of a bar path as [x, base, height towards the top (negative: downwards)]. */
function bars(d: string | null | undefined): Array<{ x: number; base: number; up: number }> {
  return [...(d ?? '').matchAll(/M(-?[\d.]+) (-?[\d.]+)v(-?[\d.]+)h/g)].map((match) => ({
    x: Number(match[1]),
    base: Number(match[2]),
    up: -Number(match[3]),
  }));
}

/** Move the pointer over the n-th point of a sparkline. */
function hover(grid: AeGrid, row: number, share: number): void {
  const svg = svgOf(grid, row);
  const rect = svg.getBoundingClientRect();
  svg.dispatchEvent(
    new PointerEvent('pointermove', {
      bubbles: true,
      composed: true,
      pointerType: 'mouse',
      clientX: rect.left + rect.width * share,
      clientY: rect.top + rect.height / 2,
    }),
  );
}

type Rgb = [number, number, number];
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

describe('ae-grid sparkline points', () => {
  describe('points of interest', () => {
    it('a sparkline that asks for nothing is one path, as before', async () => {
      const grid = await mount({ columns: columnsWith({}), data: rowsOf(5), rowId: 'id' }, SIZE);
      expect(svgOf(grid, 0).querySelectorAll('path').length).to.equal(1);
      expect(svgOf(grid, 0).children.length).to.equal(1);
      expect(svgOf(grid, 0).getAttribute('class')).to.equal(
        'cell-widget cell-sparkline cell-sparkline-line cell-sparkline-dots',
      );
    });

    it('marks the first, last, lowest and highest point on the line', async () => {
      const grid = await mount(
        {
          columns: columnsWith({ points: ['first', 'last', 'min', 'max'] }),
          data: rowsOf(5),
          rowId: 'id',
        },
        SIZE,
      );
      const line = linePoints(
        (svgOf(grid, 0).querySelector('path') as SVGPathElement).getAttribute('d') as string,
      );
      expect(line.length).to.equal(10);
      const marked = dots(pathOf(grid, 0, 'points')?.getAttribute('d'));
      // First (index 0), lowest (the first -5, index 4), highest (the first 9, index 5), last.
      expect(marked).to.deep.equal([line[0], line[4], line[5], line[9]]);
      // No path for negative points was asked for.
      expect(pathOf(grid, 0, 'negative') === null).to.equal(true);
      // The marker is drawn as a disc larger than the line is thick.
      const style = getComputedStyle(pathOf(grid, 0, 'points') as Element);
      expect(style.strokeLinecap).to.equal('round');
      expect(parseFloat(style.strokeWidth)).to.be.at.least(4);
      expect(style.fill).to.equal('none');
    });

    it('marks negative points in their own colour, and `true` marks everything', async () => {
      const grid = await mount(
        { columns: columnsWith({ points: true, axis: true }), data: rowsOf(5), rowId: 'id' },
        SIZE,
      );
      const line = linePoints(
        (svgOf(grid, 0).querySelector('path') as SVGPathElement).getAttribute('d') as string,
      );
      expect(dots(pathOf(grid, 0, 'negative')?.getAttribute('d'))).to.deep.equal([
        line[1],
        line[4],
        line[8],
      ]);
      expect(dots(pathOf(grid, 0, 'points')?.getAttribute('d')).length).to.equal(4);
      const negative = getComputedStyle(pathOf(grid, 0, 'negative') as Element).stroke;
      const marker = getComputedStyle(pathOf(grid, 0, 'points') as Element).stroke;
      const lineColour = getComputedStyle(svgOf(grid, 0).querySelector('path') as Element).stroke;
      expect(new Set([negative, marker, lineColour]).size).to.equal(3);
      // The axis is the line of zero: negative points are below it, the others not.
      const axis = (pathOf(grid, 0, 'axis') as SVGPathElement).getAttribute('d') as string;
      const zero = Number((axis.match(/^M0 (-?[\d.]+)H100$/) as RegExpMatchArray)[1]);
      TREND.forEach((value, index) => {
        if (value < 0) expect(line[index][1]).to.be.greaterThan(zero);
        else if (value > 0) expect(line[index][1]).to.be.lessThan(zero);
        else expect(line[index][1]).to.be.closeTo(zero, 0.01);
      });
    });

    it('the colours come from custom properties and stand out in light and dark', async () => {
      for (const scheme of ['light', 'dark'] as const) {
        await media({ colorScheme: scheme });
        try {
          const grid = await mount(
            {
              columns: columnsWith({ points: true, variant: 'line' }),
              data: rowsOf(3),
              rowId: 'id',
            },
            SIZE,
          );
          grid.style.colorScheme = scheme;
          // The surface the grid draws on (its own `--_bg`: the canvas colour of the scheme).
          const probe = document.createElement('span');
          probe.style.cssText = `color-scheme:${scheme};background:Canvas`;
          document.body.appendChild(probe);
          const surface = rgb(getComputedStyle(probe).backgroundColor);
          probe.remove();
          expect(luminance(surface) > 0.5).to.equal(scheme === 'light');
          const negative = rgb(getComputedStyle(pathOf(grid, 0, 'negative') as Element).stroke);
          const marker = rgb(getComputedStyle(pathOf(grid, 0, 'points') as Element).stroke);
          expect(contrast(negative, surface), `negative, ${scheme}`).to.be.at.least(3);
          expect(contrast(marker, surface), `marker, ${scheme}`).to.be.at.least(3);
          grid.style.setProperty('--ae-grid-sparkline-negative', 'rgb(1, 2, 3)');
          grid.style.setProperty('--ae-grid-sparkline-marker', 'rgb(4, 5, 6)');
          expect(getComputedStyle(pathOf(grid, 0, 'negative') as Element).stroke).to.equal(
            'rgb(1, 2, 3)',
          );
          expect(getComputedStyle(pathOf(grid, 0, 'points') as Element).stroke).to.equal(
            'rgb(4, 5, 6)',
          );
        } finally {
          await media({ colorScheme: 'light' });
        }
      }
    });
  });

  describe('column sparkline', () => {
    it('draws bars from the line of zero: positive up, negative down in another colour', async () => {
      const grid = await mount(
        { columns: columnsWith({ variant: 'column' }), data: rowsOf(5), rowId: 'id' },
        SIZE,
      );
      const svg = svgOf(grid, 0);
      expect(svg.classList.contains('cell-sparkline-column')).to.equal(true);
      const up = bars((svg.querySelector('path') as SVGPathElement).getAttribute('d'));
      const down = bars(pathOf(grid, 0, 'negative')?.getAttribute('d'));
      expect(up.length).to.equal(TREND.filter((value) => value >= 0).length);
      expect(down.length).to.equal(TREND.filter((value) => value < 0).length);
      // The axis line is drawn without being asked for, at the base of every bar.
      const axis = (pathOf(grid, 0, 'axis') as SVGPathElement).getAttribute('d') as string;
      const zero = Number((axis.match(/^M0 (-?[\d.]+)H100$/) as RegExpMatchArray)[1]);
      for (const bar of [...up, ...down]) expect(bar.base).to.equal(zero);
      for (const bar of up) expect(bar.up).to.be.greaterThan(0);
      for (const bar of down) expect(bar.up).to.be.lessThan(0);
      // Lengths are in proportion: 9 is to 3 as three to one, -5 to -2 as five to two.
      const positives = TREND.filter((value) => value >= 0);
      const nine = up[positives.indexOf(9)].up;
      const three = up[positives.indexOf(3)].up;
      expect(nine / three).to.be.closeTo(3, 0.05);
      expect(down[1].up / down[0].up).to.be.closeTo(2.5, 0.05);
      // Bars stand side by side in the order of the values.
      const xs = [...up, ...down].map((bar) => bar.x).sort((a, b) => a - b);
      expect(new Set(xs).size).to.equal(10);
      // Two colours, both filled.
      const positive = getComputedStyle(svg.querySelector('path') as Element).fill;
      const negative = getComputedStyle(pathOf(grid, 0, 'negative') as Element).fill;
      expect(positive).not.to.equal(negative);
      expect(negative).not.to.equal('none');
      const box = (pathOf(grid, 0, 'negative') as SVGPathElement).getBoundingClientRect();
      const upBox = (svg.querySelector('path') as SVGPathElement).getBoundingClientRect();
      expect(box.top).to.be.at.least(upBox.bottom - 1.5);
    });

    it('axis: false leaves the line out; marked bars are drawn in the marker colour', async () => {
      const grid = await mount(
        {
          columns: columnsWith({ variant: 'column', axis: false, points: ['min', 'max'] }),
          data: rowsOf(5),
          rowId: 'id',
        },
        SIZE,
      );
      expect(pathOf(grid, 0, 'axis') === null).to.equal(true);
      const marked = bars(pathOf(grid, 0, 'points')?.getAttribute('d'));
      expect(marked.length).to.equal(2);
      // The lowest hangs down, the highest stands up.
      expect(marked[0].up).to.be.lessThan(0);
      expect(marked[1].up).to.be.greaterThan(0);
      expect(getComputedStyle(pathOf(grid, 0, 'points') as Element).fill).not.to.equal('none');
    });

    it('with forced colours the sign is read from the axis and marked points stand out', async () => {
      await media({ forcedColors: 'active' });
      try {
        const grid = await mount(
          {
            columns: columnsWith({ variant: 'column', points: ['max'] }),
            data: rowsOf(5),
            rowId: 'id',
          },
          SIZE,
        );
        const svg = svgOf(grid, 0);
        const positive = getComputedStyle(svg.querySelector('path') as Element).fill;
        const negative = getComputedStyle(pathOf(grid, 0, 'negative') as Element).fill;
        const marker = getComputedStyle(pathOf(grid, 0, 'points') as Element).fill;
        // One system colour for the bars, whatever their sign: the axis line tells them apart.
        expect(negative).to.equal(positive);
        expect(marker).not.to.equal(positive);
        const axis = getComputedStyle(pathOf(grid, 0, 'axis') as Element);
        expect(axis.stroke).to.equal(positive);
        const box = (pathOf(grid, 0, 'negative') as SVGPathElement).getBoundingClientRect();
        const line = (pathOf(grid, 0, 'axis') as SVGPathElement).getBoundingClientRect();
        expect(box.top).to.be.at.least(line.top - 1);
      } finally {
        await media({ forcedColors: 'none' });
      }
    });
  });

  describe('tooltip of a point', () => {
    it('the pointer shows the value of the point under it', async () => {
      const grid = await mount(
        { columns: columnsWith({}), data: rowsOf(8), rowId: 'id', locale: 'en-US' },
        SIZE,
      );
      expect(tipOf(grid) === null).to.equal(true);
      hover(grid, 2, 0);
      const tip = tipOf(grid) as HTMLElement;
      expect(tip.textContent).to.equal('1 of 10: 4 (first)');
      expect(tip.getAttribute('role')).to.equal('tooltip');
      expect(tip.getAttribute('part')).to.equal('sparkline-tooltip');
      expect(tip.matches(':popover-open')).to.equal(true);
      // Inside the cell it describes: the grid role owns rows only.
      expect((grid.getCellElement(2, 'trend') as HTMLElement).contains(tip)).to.equal(true);
      // Near the point: above the sparkline, over its left end.
      const rect = svgOf(grid, 2).getBoundingClientRect();
      const box = tip.getBoundingClientRect();
      expect(box.bottom).to.be.at.most(rect.top);
      expect(Math.abs((box.left + box.right) / 2 - rect.left)).to.be.at.most(box.width / 2 + 5);
      // The point is marked on the line.
      const line = linePoints(
        (svgOf(grid, 2).querySelector('path') as SVGPathElement).getAttribute('d') as string,
      );
      expect(dots(pathOf(grid, 2, 'cursor')?.getAttribute('d'))).to.deep.equal([line[0]]);
      hover(grid, 2, 2 / 9);
      expect(tip.textContent).to.equal('3 of 10: 7');
      expect(dots(pathOf(grid, 2, 'cursor')?.getAttribute('d'))).to.deep.equal([line[2]]);
      hover(grid, 2, 4 / 9);
      expect(tip.textContent).to.equal('5 of 10: -5 (lowest, negative)');
      hover(grid, 2, 5 / 9);
      expect(tip.textContent).to.equal('6 of 10: 9 (highest)');
      hover(grid, 2, 1);
      expect(tip.textContent).to.equal('10 of 10: 1 (last)');
      // Another row: the same tooltip moves there.
      hover(grid, 5, 1 / 9);
      expect(root(grid).querySelectorAll('.cell-sparkline-tip').length).to.equal(1);
      expect((grid.getCellElement(5, 'trend') as HTMLElement).contains(tipOf(grid))).to.equal(true);
      expect(tipOf(grid)?.textContent).to.equal('2 of 10: -2 (negative)');
      expect(pathOf(grid, 2, 'cursor') === null).to.equal(true);
      // Leaving the cell removes it.
      (grid.getCellElement(5, 'trend') as HTMLElement).dispatchEvent(
        new PointerEvent('pointerout', {
          bubbles: true,
          composed: true,
          relatedTarget: document.body,
        }),
      );
      expect(tipOf(grid) === null).to.equal(true);
      expect(root(grid).querySelector('.cell-sparkline-cursor') === null).to.equal(true);
      // A cell without a sparkline shows none.
      (grid.getCellElement(1, 'name') as HTMLElement).dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          composed: true,
          clientX: 30,
          clientY: 80,
        }),
      );
      expect(tipOf(grid) === null).to.equal(true);
    });

    it('on bars the pointer picks the bar it is over', async () => {
      const grid = await mount(
        {
          columns: columnsWith({ variant: 'column' }),
          data: rowsOf(4),
          rowId: 'id',
          locale: 'en-US',
        },
        SIZE,
      );
      for (let i = 0; i < 10; i++) {
        hover(grid, 1, (i + 0.5) / 10);
        expect(
          tipOf(grid)?.textContent?.startsWith(`${i + 1} of 10: ${TREND[i]}`),
          `bar ${i}`,
        ).to.equal(true);
      }
    });

    it('Alt and the arrow keys walk the points of the active cell and say them', async () => {
      const grid = await mount(
        { columns: columnsWith({ points: true }), data: rowsOf(8), rowId: 'id', locale: 'en-US' },
        SIZE,
      );
      grid.focusCell(3, 'trend');
      await grid.whenIdle();
      expect(press(grid, 'ArrowRight', { altKey: true })).to.equal(false);
      expect(tipOf(grid)?.textContent).to.equal('1 of 10: 4 (first)');
      expect(live()).to.equal('1 of 10: 4 (first)');
      press(grid, 'ArrowRight', { altKey: true });
      expect(tipOf(grid)?.textContent).to.equal('2 of 10: -2 (negative)');
      expect(live()).to.equal('2 of 10: -2 (negative)');
      press(grid, 'End', { altKey: true });
      expect(tipOf(grid)?.textContent).to.equal('10 of 10: 1 (last)');
      // At the end the key is still taken, and the point stays.
      expect(press(grid, 'ArrowRight', { altKey: true })).to.equal(false);
      expect(tipOf(grid)?.textContent).to.equal('10 of 10: 1 (last)');
      press(grid, 'ArrowLeft', { altKey: true });
      expect(tipOf(grid)?.textContent).to.equal('9 of 10: -5 (negative)');
      press(grid, 'Home', { altKey: true });
      expect(tipOf(grid)?.textContent).to.equal('1 of 10: 4 (first)');
      // The active cell did not move.
      expect(grid.activeCell).to.deep.equal({ rowIndex: 3, rowId: 'r3', columnId: 'trend' });
      // Escape closes the tooltip and nothing else.
      expect(press(grid, 'Escape')).to.equal(false);
      expect(tipOf(grid) === null).to.equal(true);
      expect(grid.activeCell?.rowIndex).to.equal(3);
      // From nothing, Alt+ArrowLeft starts at the last point.
      press(grid, 'ArrowLeft', { altKey: true });
      expect(tipOf(grid)?.textContent).to.equal('10 of 10: 1 (last)');
      // A plain arrow key moves the active cell, and the tooltip goes.
      press(grid, 'ArrowDown');
      await grid.whenIdle();
      expect(tipOf(grid) === null).to.equal(true);
      expect(grid.activeCell?.rowIndex).to.equal(4);
      // On a cell that is no sparkline the keys are not taken.
      grid.focusCell(4, 'name');
      await grid.whenIdle();
      expect(press(grid, 'ArrowRight', { altKey: true })).to.equal(true);
      expect(tipOf(grid) === null).to.equal(true);
      expect(grid.activeCell?.columnId).to.equal('name');
    });

    it('goes when the rows scroll, when the value changes and when focus leaves', async () => {
      const data = rowsOf(200);
      const grid = await mount(
        { columns: columnsWith({}), data, rowId: 'id', editMode: 'apply' },
        SIZE,
      );
      hover(grid, 1, 0.5);
      expect(tipOf(grid) !== null).to.equal(true);
      await scrollTo(grid, 600);
      expect(tipOf(grid) === null).to.equal(true);
      await scrollTo(grid, 0);
      hover(grid, 1, 0.5);
      expect(tipOf(grid) !== null).to.equal(true);
      grid.applyEdits([{ rowId: 'r1', columnId: 'trend', value: [1, 2, 3] }]);
      await grid.whenIdle();
      expect(tipOf(grid) === null).to.equal(true);
      hover(grid, 1, 1);
      expect(tipOf(grid)?.textContent).to.equal('3 of 3: 3 (last, highest)');
      // Escape closes it wherever the focus is.
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(tipOf(grid) === null).to.equal(true);
      grid.focusCell(1, 'trend');
      await grid.whenIdle();
      press(grid, 'ArrowRight', { altKey: true });
      expect(tipOf(grid) !== null).to.equal(true);
      (root(grid).activeElement as HTMLElement).blur();
      expect(tipOf(grid) === null).to.equal(true);
    });

    it('tooltip: false shows none and leaves the keys alone', async () => {
      const grid = await mount(
        { columns: columnsWith({ tooltip: false }), data: rowsOf(4), rowId: 'id' },
        SIZE,
      );
      hover(grid, 1, 0.5);
      expect(tipOf(grid) === null).to.equal(true);
      grid.focusCell(1, 'trend');
      await grid.whenIdle();
      expect(press(grid, 'ArrowRight', { altKey: true })).to.equal(true);
      expect(tipOf(grid) === null).to.equal(true);
    });

    it('the words come from the message table and the numbers from the locale', async () => {
      const grid = await mount(
        {
          columns: columnsWith({}),
          data: rowsOf(3, () => [1234.5, -0.25]),
          rowId: 'id',
          locale: 'de-DE',
          messages: {
            sparkPoint: 'Punkt {index}/{count} = {value}',
            sparkPointNoted: 'Punkt {index}/{count} = {value} [{notes}]',
            sparkFirst: 'erster',
            sparkHighest: 'höchster',
            sparkLast: 'letzter',
            sparkLowest: 'niedrigster',
            sparkNegative: 'negativ',
          },
        },
        SIZE,
      );
      hover(grid, 0, 0);
      expect(tipOf(grid)?.textContent).to.equal('Punkt 1/2 = 1.234,5 [erster, höchster]');
      hover(grid, 0, 1);
      const list = new Intl.ListFormat('de-DE', { style: 'short', type: 'unit' }).format([
        'letzter',
        'niedrigster',
        'negativ',
      ]);
      expect(tipOf(grid)?.textContent).to.equal(`Punkt 2/2 = -0,25 [${list}]`);
      expect(DEFAULT_MESSAGES.sparkPoint).to.equal('{index} of {count}: {value}');
    });

    it('passes the accessibility checks while a tooltip shows', async () => {
      const grid = await mount(
        { columns: columnsWith({ points: true, variant: 'column' }), data: rowsOf(6), rowId: 'id' },
        SIZE,
      );
      grid.focusCell(2, 'trend');
      await grid.whenIdle();
      press(grid, 'ArrowRight', { altKey: true });
      expect(tipOf(grid) !== null).to.equal(true);
      await expect(grid).to.be.accessible();
    });
  });

  describe('hostile input', () => {
    it('ignores options it does not understand, with a warning', async () => {
      const warned = warnings();
      try {
        const cases: Array<[Record<string, unknown>, number]> = [
          [{ points: 'max' }, 1],
          [{ points: 7 }, 1],
          [{ points: {} }, 1],
          [{ points: ['max', 'nope', 5, null, {}, '__proto__', 'constructor'] }, 2],
          [{ points: Array.from({ length: 10_000 }, () => 'min') }, 2],
          [{ axis: 'yes' }, 1],
          [{ tooltip: 0 }, 1],
          [{ variant: 'pie' }, 1],
          [{ points: false, axis: null, tooltip: undefined }, 1],
        ];
        for (const [cell, paths] of cases) {
          const grid = await mount(
            { columns: columnsWith(cell), data: rowsOf(2), rowId: 'id' },
            SIZE,
          );
          expect(svgOf(grid, 0).querySelectorAll('path').length, JSON.stringify(cell)).to.equal(
            paths,
          );
          hover(grid, 0, 0.5);
          expect(tipOf(grid) !== null, JSON.stringify(cell)).to.equal(true);
        }
        expect(warned.list.filter((text) => text.includes('.points')).length).to.be.at.least(4);
        expect(warned.list.some((text) => text.includes('.axis'))).to.equal(true);
        expect(warned.list.some((text) => text.includes('.tooltip'))).to.equal(true);
        expect(warned.list.some((text) => text.includes('.variant'))).to.equal(true);
      } finally {
        warned.restore();
      }
    });

    it('one value, equal values, 500 values and values that are no numbers', async () => {
      const values: unknown[] = [
        [5],
        [3, 3, 3],
        Array.from({ length: 500 }, (_, i) => (i % 7) - 3),
        [NaN, Infinity, 'x', null, 2, -1],
        '<img src=x onerror=1>, 4, 5',
        [1e308, -1e308],
        [0, 0],
        [],
        'nothing',
      ];
      const grid = await mount(
        {
          columns: columnsWith({ points: true, axis: true, variant: 'column' }),
          data: rowsOf(values.length, (i) => values[i]),
          rowId: 'id',
          locale: 'en-US',
        },
        { width: 600, height: 500 },
      );
      for (let i = 0; i < 7; i++) {
        const svg = svgOf(grid, i);
        for (const path of svg.querySelectorAll('path')) {
          expect(/NaN|Infinity|undefined/.test(path.getAttribute('d') ?? ''), `row ${i}`).to.equal(
            false,
          );
        }
      }
      // Nothing to draw: the cell shows its text.
      expect(
        (grid.getCellElement(7, 'trend') as HTMLElement).querySelector('svg') === null,
      ).to.equal(true);
      expect((grid.getCellElement(8, 'trend') as HTMLElement).textContent).to.equal('nothing');
      expect(root(grid).querySelector('img') === null).to.equal(true);
      hover(grid, 0, 0.5);
      expect(tipOf(grid)?.textContent).to.equal('1 of 1: 5 (first, last, lowest, highest)');
      hover(grid, 2, 1);
      // 200 points are drawn and can be reached, no more.
      expect(tipOf(grid)?.textContent?.startsWith('200 of 200: ')).to.equal(true);
      hover(grid, 3, 0.99);
      expect(tipOf(grid)?.textContent).to.equal('2 of 2: -1 (last, lowest, negative)');
      hover(grid, 4, 0.01);
      expect(tipOf(grid)?.textContent).to.equal('1 of 2: 4 (first, lowest)');
    });

    it('scrolling creates no elements, with markers, axis and tooltips on', async () => {
      const grid = await mount(
        {
          columns: columnsWith({ points: true, axis: true, variant: 'column' }),
          data: rowsOf(2000, (i) => TREND.map((value) => value + (i % 5))),
          rowId: 'id',
        },
        SIZE,
      );
      await scrollTo(grid, 300);
      hover(grid, 12, 0.5);
      await scrollTo(grid, 600);
      let created = 0;
      const create = Document.prototype.createElement;
      const createNS = Document.prototype.createElementNS;
      Document.prototype.createElement = function (this: Document, ...args: unknown[]) {
        created++;
        return (create as (...rest: unknown[]) => HTMLElement).apply(this, args);
      } as typeof create;
      Document.prototype.createElementNS = function (this: Document, ...args: unknown[]) {
        created++;
        return (createNS as (...rest: unknown[]) => Element).apply(this, args);
      } as typeof createNS;
      try {
        for (let top = 900; top <= 20_000; top += 1700) await scrollTo(grid, top);
        const row = Math.floor(20_000 / 32) + 2;
        hover(grid, row, 0.3);
        expect(tipOf(grid) !== null).to.equal(true);
      } finally {
        Document.prototype.createElement = create;
        Document.prototype.createElementNS = createNS;
      }
      expect(created).to.equal(0);
    });
  });
});
