import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridChart } from '../src/index';
import { heap, keyPress, media } from './input';
import { mount, root } from './helpers';

// The legend of a chart with many series. Every entry is in sight where the plot can spare the
// room; where it cannot, the legend keeps to its bounds and a button shows all of it in the room
// of the plot. Nothing of a panel is cut off at its lower edge.

const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(null)));

async function settled(grid: AeGrid): Promise<void> {
  for (let turn = 0; turn < 3; turn++) {
    await grid.whenIdle();
    await frame();
  }
  await grid.whenIdle();
}

function key(target: Element, name: string): boolean {
  return target.dispatchEvent(
    new KeyboardEvent('keydown', { key: name, bubbles: true, composed: true, cancelable: true }),
  );
}

// Names of which two stand in a row of a chart 390 pixels wide.
const NAMES = [
  'Revenue north plan',
  'Revenue south plan',
  'Operating cost plan',
  'Marketing spend plan',
  'Net margin forecast',
  'Headcount forecast',
  'Returns and refunds',
  'Shipping and freight',
  'Discounts granted',
  'Taxes and duties paid',
];

function many(count: number, name = (s: number) => NAMES[s % NAMES.length]) {
  const cols: Array<Record<string, unknown>> = [{ id: 'month', header: 'Month' }];
  for (let s = 0; s < count; s++) {
    cols.push({
      id: `s${s}`,
      header: s < NAMES.length ? name(s) : `${name(s)} ${s}`,
      type: 'number',
    });
  }
  const rows = [];
  for (let r = 0; r < 24; r++) {
    const row: Record<string, unknown> = { month: `M${r % 6}` };
    for (let s = 0; s < count; s++) row[`s${s}`] = 3 + ((r * 7 + s * 13) % 23);
    rows.push(row);
  }
  return { cols, rows, ids: cols.slice(1).map((col) => col.id as string) };
}

const panel = (grid: AeGrid, id = 'c') =>
  root(grid).querySelector(`.chart[data-chart-id="${id}"]`) as HTMLElement;
const part = (grid: AeGrid, name: string, id = 'c') =>
  panel(grid, id).querySelector(`[part~="${name}"]`) as HTMLElement;
const legendOf = (grid: AeGrid, id = 'c') => part(grid, 'chart-legend', id);
const plotOf = (grid: AeGrid, id = 'c') => part(grid, 'chart-plot', id);
const toggleOf = (grid: AeGrid, id = 'c') => part(grid, 'chart-legend-toggle', id);
const entries = (grid: AeGrid, id = 'c') => [
  ...legendOf(grid, id).querySelectorAll<HTMLElement>('[part~="chart-legend-item"]'),
];
const active = (grid: AeGrid) => root(grid).activeElement as HTMLElement;

/** The entries that lie inside the legend's box and inside the panel, wholly. */
function inSight(grid: AeGrid, id = 'c'): number {
  const box = legendOf(grid, id).getBoundingClientRect();
  const frameBox = panel(grid, id).getBoundingClientRect();
  return entries(grid, id).filter((entry) => {
    const rect = entry.getBoundingClientRect();
    return (
      rect.top >= box.top - 0.5 &&
      rect.bottom <= Math.min(box.bottom, frameBox.bottom) + 0.5 &&
      rect.left >= box.left - 0.5 &&
      rect.right <= box.right + 0.5
    );
  }).length;
}

/** Shown: laid out, with a box. */
const shown = (element: HTMLElement) => element.getClientRects().length > 0;

/**
 * What holds of a legend however it was laid out. Entries are behind a scroll only where the
 * plot had no room to spare for them, and then there is a button that shows all; the plot keeps
 * its smallest height; nothing reaches past the lower edge of the panel.
 */
function check(grid: AeGrid, what: string, id = 'c'): 'all' | 'bounded' {
  const legend = legendOf(grid, id);
  const plot = plotOf(grid, id);
  const toggle = toggleOf(grid, id);
  const box = panel(grid, id).getBoundingClientRect();
  const over = legend.scrollHeight - legend.clientHeight > 1;
  expect(plot.clientHeight >= 96, `${what}: the plot is ${plot.clientHeight} high`).to.equal(true);
  expect(legend.getBoundingClientRect().bottom <= box.bottom + 0.5, `${what}: legend`).to.equal(
    true,
  );
  if (!over) {
    expect(inSight(grid, id), what).to.equal(entries(grid, id).length);
    expect(legend.hasAttribute('data-more'), what).to.equal(false);
    expect(shown(toggle), `${what}: no button where nothing is out of sight`).to.equal(false);
    return 'all';
  }
  // Out of sight for a reason: with every entry in sight the plot would have less than its
  // smallest height, or less than two fifths of the room the two share.
  const room = plot.clientHeight + legend.clientHeight;
  const left = room - legend.scrollHeight;
  expect(left < 96 || left < room * 0.4, `${what}: ${left} of ${room} were left`).to.equal(true);
  expect(shown(toggle), `${what}: the button`).to.equal(true);
  expect(toggle.getBoundingClientRect().bottom <= box.bottom + 0.5, `${what}: button`).to.equal(
    true,
  );
  expect(toggle.textContent, what).to.equal(`Show all ${entries(grid, id).length}`);
  expect(toggle.getAttribute('aria-expanded'), what).to.equal('false');
  return 'bounded';
}

async function chartOf(
  size: { width: number; height: number },
  count: number,
  chart: Partial<AeGridChart> = {},
  style: Record<string, string> = {},
) {
  const { cols, rows, ids } = many(count);
  const grid = await mount({ columns: cols, data: rows }, size);
  for (const [name, value] of Object.entries(style)) grid.style.setProperty(name, value);
  grid.charts = [{ id: 'c', type: 'line', category: 'month', series: ids, ...chart }];
  await settled(grid);
  return { grid, ids };
}

describe('ae-grid charts: a legend of many series', function () {
  this.timeout(60000);

  it('ten series, two to a row at 390 pixels, are all in sight in a chart 350 pixels high', async () => {
    const { grid } = await chartOf(
      { width: 390, height: 700 },
      10,
      {},
      {
        '--ae-grid-chart-height': '350px',
      },
    );
    expect(Math.round(panel(grid).getBoundingClientRect().height)).to.equal(350);
    const legend = legendOf(grid);
    // Five rows of two: more than the 119 pixels a third of the panel would give.
    expect(entries(grid).length).to.equal(10);
    expect(new Set(entries(grid).map((entry) => Math.round(entry.offsetTop))).size).to.equal(5);
    expect(legend.scrollHeight > 119).to.equal(true);
    expect(inSight(grid)).to.equal(10);
    expect(legend.scrollHeight - legend.clientHeight <= 1).to.equal(true);
    expect(legend.hasAttribute('data-more')).to.equal(false);
    expect(check(grid, 'ten at 390')).to.equal('all');
    // The drawing was made for the room that is left.
    const svg = plotOf(grid).querySelector('svg') as SVGSVGElement;
    expect(Math.abs(svg.getBoundingClientRect().height - plotOf(grid).clientHeight) <= 1).to.equal(
      true,
    );
  });

  it('entries are behind a scroll only where the plot has no room to spare for them', async () => {
    const { grid, ids } = await chartOf(
      { width: 390, height: 700 },
      30,
      { series: [] },
      {
        '--ae-grid-chart-height': '350px',
      },
    );
    const seen: string[] = [];
    for (let count = 2; count <= 30; count += 2) {
      grid.updateChart('c', { series: ids.slice(0, count) });
      await settled(grid);
      expect(entries(grid).length).to.equal(count);
      seen.push(check(grid, `${count} series`));
    }
    // Both sides of the boundary are met, and the boundary is met once.
    const first = seen.indexOf('bounded');
    expect(first > 4, seen.join(' ')).to.equal(true);
    expect(seen.slice(first).every((state) => state === 'bounded')).to.equal(true);
    // Fewer again: back to every entry in sight, without a button.
    grid.updateChart('c', { series: ids.slice(0, 6) });
    await settled(grid);
    expect(check(grid, 'six again')).to.equal('all');
  });

  it('follows the size of the panel with the same series', async () => {
    const { grid } = await chartOf(
      { width: 390, height: 700 },
      10,
      {},
      {
        '--ae-grid-chart-height': '350px',
      },
    );
    expect(check(grid, 'at 350')).to.equal('all');
    grid.style.setProperty('--ae-grid-chart-height', '260px');
    await settled(grid);
    expect(check(grid, 'at 260')).to.equal('bounded');
    grid.style.setProperty('--ae-grid-chart-height', '350px');
    await settled(grid);
    expect(check(grid, 'at 350 again')).to.equal('all');
    // Narrower: the names stand one to a row, and no longer fit.
    grid.style.width = '256px';
    await settled(grid);
    expect(new Set(entries(grid).map((entry) => Math.round(entry.offsetTop))).size).to.equal(10);
    expect(check(grid, 'at 256 wide')).to.equal('bounded');
    grid.style.width = '900px';
    await settled(grid);
    expect(check(grid, 'at 900 wide')).to.equal('all');
  });

  it('the button shows all of the legend in the room of the plot, and gives the room back', async () => {
    const { grid } = await chartOf({ width: 390, height: 560 }, 10);
    expect(check(grid, 'closed')).to.equal('bounded');
    const legend = legendOf(grid);
    const toggle = toggleOf(grid);
    const before = inSight(grid);
    expect(before < 10).to.equal(true);
    expect(toggle.tagName).to.equal('BUTTON');
    expect(toggle.getAttribute('aria-controls')).to.equal(legend.id);
    expect(legend.id !== '').to.equal(true);
    // Beside the legend and after it in the order of the keyboard; never one of its entries.
    expect(toggle.parentElement === legend.parentElement).to.equal(true);
    expect(
      (legend.compareDocumentPosition(toggle) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
    ).to.equal(true);
    expect(toggle.tabIndex).to.equal(0);
    expect(toggle.getBoundingClientRect().height >= 24).to.equal(true);
    let renders = 0;
    grid.addEventListener('ae-grid-chart-render', () => renders++);

    toggle.focus();
    toggle.click();
    await settled(grid);
    expect(toggleOf(grid).getAttribute('aria-expanded')).to.equal('true');
    expect(toggleOf(grid).textContent).to.equal('Show the chart');
    expect(active(grid) === toggleOf(grid)).to.equal(true);
    expect(shown(plotOf(grid))).to.equal(false);
    expect(inSight(grid)).to.equal(10);
    expect(legend.scrollHeight - legend.clientHeight <= 1).to.equal(true);
    expect(legend.hasAttribute('data-more')).to.equal(false);
    const box = panel(grid).getBoundingClientRect();
    expect(legend.getBoundingClientRect().bottom <= box.bottom + 0.5).to.equal(true);
    expect(toggleOf(grid).getBoundingClientRect().bottom <= box.bottom + 0.5).to.equal(true);
    // The panel is as high as it was: the legend took the room of the plot, no more.
    expect(Math.round(box.height)).to.equal(288);

    // The entries are the toolbar they were: one stop, End goes to the last, Space switches.
    const stops = entries(grid).filter((entry) => entry.tabIndex === 0);
    expect(stops.length).to.equal(1);
    stops[0].focus();
    expect(key(active(grid), 'End')).to.equal(false);
    expect(active(grid) === entries(grid)[9]).to.equal(true);
    entries(grid)[9].click();
    await settled(grid);
    expect(grid.charts[0].hiddenSeries).to.deep.equal(['s9']);
    expect(entries(grid)[9].getAttribute('aria-pressed')).to.equal('false');
    expect(active(grid) === entries(grid)[9]).to.equal(true);
    // Still open: a drawing does not close it.
    expect(toggleOf(grid).getAttribute('aria-expanded')).to.equal('true');
    expect(inSight(grid)).to.equal(10);

    // Escape in the legend gives the room back and puts the focus on the button.
    expect(key(active(grid), 'Escape')).to.equal(false);
    await settled(grid);
    expect(active(grid) === toggleOf(grid)).to.equal(true);
    expect(toggleOf(grid).getAttribute('aria-expanded')).to.equal('false');
    expect(toggleOf(grid).textContent).to.equal('Show all 10');
    expect(shown(plotOf(grid))).to.equal(true);
    expect(check(grid, 'closed again')).to.equal('bounded');
    // The chart is drawn for its room again, with the series that was switched off left out.
    const svg = plotOf(grid).querySelector('svg') as SVGSVGElement;
    expect(Math.abs(svg.getBoundingClientRect().width - plotOf(grid).clientWidth) <= 1).to.equal(
      true,
    );
    expect(Math.abs(svg.getBoundingClientRect().height - plotOf(grid).clientHeight) <= 1).to.equal(
      true,
    );
    expect(plotOf(grid).querySelectorAll('.chart-mark').length).to.equal(9 * 6);
    expect(renders > 0).to.equal(true);

    // The button closes it too, and Escape on a closed legend is not taken.
    toggleOf(grid).click();
    await settled(grid);
    expect(shown(plotOf(grid))).to.equal(false);
    toggleOf(grid).click();
    await settled(grid);
    expect(shown(plotOf(grid))).to.equal(true);
    expect(key(toggleOf(grid), 'Escape')).to.equal(true);
  });

  it('an open legend closes by itself when everything fits again', async () => {
    const { grid, ids } = await chartOf({ width: 390, height: 560 }, 10);
    toggleOf(grid).click();
    await settled(grid);
    expect(shown(plotOf(grid))).to.equal(false);
    grid.updateChart('c', { series: ids.slice(0, 3) });
    await settled(grid);
    expect(shown(plotOf(grid))).to.equal(true);
    expect(check(grid, 'three')).to.equal('all');
    // And is closed when the series come back.
    grid.updateChart('c', { series: ids });
    await settled(grid);
    expect(check(grid, 'ten again')).to.equal('bounded');
    expect(shown(plotOf(grid))).to.equal(true);
    // No legend at all: no button.
    grid.updateChart('c', { legend: false });
    await settled(grid);
    expect(shown(toggleOf(grid))).to.equal(false);
    expect(shown(plotOf(grid))).to.equal(true);
  });

  it('fifty series: the entries are bounded, and an open legend that the panel cannot hold scrolls', async () => {
    const { grid } = await chartOf({ width: 320, height: 560 }, 60);
    // Sixty were asked for; fifty are drawn.
    expect(entries(grid).length).to.equal(50);
    expect(panel(grid).querySelectorAll('.chart-legend > *').length).to.equal(50);
    expect(panel(grid).querySelectorAll('[part~="chart-legend-toggle"]').length).to.equal(1);
    expect(check(grid, 'fifty')).to.equal('bounded');
    expect(toggleOf(grid).textContent).to.equal('Show all 50');
    const closed = inSight(grid);
    toggleOf(grid).click();
    await settled(grid);
    const legend = legendOf(grid);
    const box = panel(grid).getBoundingClientRect();
    expect(inSight(grid) > closed * 2).to.equal(true);
    expect(legend.scrollHeight > legend.clientHeight).to.equal(true);
    expect(legend.hasAttribute('data-more')).to.equal(true);
    expect(legend.getBoundingClientRect().bottom <= box.bottom + 0.5).to.equal(true);
    expect(toggleOf(grid).getBoundingClientRect().bottom <= box.bottom + 0.5).to.equal(true);
    expect(Math.round(box.height)).to.equal(288);
    // The keyboard reaches the last entry there.
    entries(grid)[0].focus();
    key(active(grid), 'End');
    await frame();
    const last = entries(grid)[49].getBoundingClientRect();
    const frameBox = legend.getBoundingClientRect();
    expect(active(grid) === entries(grid)[49]).to.equal(true);
    expect(last.top >= frameBox.top - 0.5 && last.bottom <= frameBox.bottom + 0.5).to.equal(true);
  });

  it('the list of slices of a pie has the same button', async () => {
    const rows = [];
    for (let i = 0; i < 12; i++)
      rows.push({ name: `A category with a long name, number ${i + 1}`, n: 5 + i });
    const grid = await mount(
      {
        columns: [
          { id: 'name', header: 'Name' },
          { id: 'n', header: 'N', type: 'number' as const },
        ],
        data: rows,
        charts: [{ id: 'c', type: 'pie', category: 'name', series: ['n'] }],
      },
      { width: 420, height: 620 },
    );
    grid.style.setProperty('--ae-grid-chart-height', '370px');
    await settled(grid);
    const legend = legendOf(grid);
    expect(legend.getAttribute('role')).to.equal('list');
    expect(check(grid, 'pie')).to.equal('bounded');
    expect(toggleOf(grid).textContent).to.equal('Show all 12');
    // A list has only its items in it.
    expect(
      [...legend.children].every((child) => child.getAttribute('role') === 'listitem'),
    ).to.equal(true);
    expect(legend.getAttribute('tabindex')).to.equal('0');
    toggleOf(grid).click();
    await settled(grid);
    expect(inSight(grid)).to.equal(12);
    expect(legend.scrollHeight - legend.clientHeight <= 1).to.equal(true);
    // Nothing to scroll: the list is no stop of its own.
    expect(legend.hasAttribute('tabindex')).to.equal(false);
    await expect(grid).to.be.accessible();
    // Escape on the button closes it.
    toggleOf(grid).focus();
    expect(key(toggleOf(grid), 'Escape')).to.equal(false);
    await settled(grid);
    expect(toggleOf(grid).getAttribute('aria-expanded')).to.equal('false');
    expect(shown(plotOf(grid))).to.equal(true);
    expect(plotOf(grid).querySelectorAll('.chart-mark').length).to.equal(12);
  });

  for (const placement of ['dialog', 'below', 'side'] as const) {
    it(`focusChart() enters a chart ${placement === 'dialog' ? 'in a floating panel' : `${placement} the rows`} whose legend is open, on its button`, async () => {
      const { grid } = await chartOf({ width: 900, height: 560 }, 50, { placement });
      expect(grid.focusChart('c')).to.equal(true);
      expect(active(grid) === plotOf(grid)).to.equal(true);
      toggleOf(grid).click();
      await settled(grid);
      expect(shown(plotOf(grid))).to.equal(false);
      grid.focusCell(1, 'month');
      expect(panel(grid).contains(active(grid))).to.equal(false);
      // The plot is not on display: the focus goes to the button that brings it back.
      expect(grid.focusChart('c')).to.equal(true);
      expect(active(grid) === toggleOf(grid)).to.equal(true);
      expect(shown(active(grid))).to.equal(true);
      expect(active(grid).textContent).to.equal('Show the chart');
      expect(active(grid).getAttribute('aria-expanded')).to.equal('true');
      // Closed from there, the plot is the way in again.
      key(active(grid), 'Escape');
      await settled(grid);
      grid.focusCell(1, 'month');
      expect(grid.focusChart('c')).to.equal(true);
      expect(active(grid) === plotOf(grid)).to.equal(true);
    });
  }

  it('F6 and Shift+F6 enter a floating chart whose legend is open, and go on from it', async () => {
    const { cols, rows, ids } = many(50);
    const grid = await mount({ columns: cols, data: rows }, { width: 900, height: 560 });
    grid.charts = ['a', 'c'].map((id) => ({
      id,
      type: 'line' as const,
      category: 'month',
      series: ids,
      placement: 'dialog' as const,
    }));
    await settled(grid);
    toggleOf(grid, 'a').click();
    await settled(grid);
    expect(shown(plotOf(grid, 'a'))).to.equal(false);
    grid.focusCell(1, 'month');
    await keyPress('F6');
    expect(active(grid) === toggleOf(grid, 'a')).to.equal(true);
    await keyPress('F6');
    expect(active(grid) === plotOf(grid, 'c')).to.equal(true);
    await keyPress('F6');
    expect(panel(grid, 'a').contains(active(grid))).to.equal(false);
    expect(panel(grid, 'c').contains(active(grid))).to.equal(false);
    await keyPress('Shift+F6');
    expect(active(grid) === plotOf(grid, 'c')).to.equal(true);
    await keyPress('Shift+F6');
    expect(active(grid) === toggleOf(grid, 'a')).to.equal(true);
    expect(shown(active(grid))).to.equal(true);
    // The dialog that holds the focus is named after the chart.
    const box = panel(grid, 'a').closest('.chart-dialog') as HTMLElement;
    expect(box.getAttribute('role')).to.equal('dialog');
    expect(
      (box.getAttribute('aria-label') ?? box.getAttribute('aria-labelledby') ?? '') !== '',
    ).to.equal(true);
    await expect(grid).to.be.accessible();
  });

  it('with the legend open, the type list keeps the focus and Escape on a tool docks the panel with the focus on something shown', async () => {
    const { grid } = await chartOf({ width: 900, height: 560 }, 50, { placement: 'dialog' });
    toggleOf(grid).click();
    await settled(grid);
    const type = panel(grid).querySelector('.chart-tools select') as HTMLSelectElement;
    type.focus();
    type.value = 'area';
    type.dispatchEvent(new Event('change', { bubbles: true }));
    await settled(grid);
    expect(grid.charts[0].type).to.equal('area');
    expect(shown(active(grid)) && panel(grid).contains(active(grid))).to.equal(true);
    expect(shown(plotOf(grid))).to.equal(false);
    // Escape on a tool docks the chart; nothing gave the focus to the panel, so it stays in it.
    key(active(grid), 'Escape');
    await settled(grid);
    expect(root(grid).querySelector('.chart-dialog') === null).to.equal(true);
    expect(panel(grid).contains(active(grid))).to.equal(true);
    expect(shown(active(grid))).to.equal(true);
  });

  it('with the legend open, the focus of a filter that is cleared goes to the button of the legend', async () => {
    const { grid } = await chartOf({ width: 390, height: 700 }, 30, { filterByCategory: true });
    const mark = plotOf(grid).querySelector('.chart-mark') as SVGElement;
    mark.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    await settled(grid);
    expect(Object.keys(grid.filters)).to.deep.equal(['month']);
    toggleOf(grid).click();
    await settled(grid);
    expect(shown(plotOf(grid))).to.equal(false);
    const clear = part(grid, 'chart-filter-clear');
    expect(shown(clear)).to.equal(true);
    clear.focus();
    clear.click();
    await settled(grid);
    expect(grid.filters).to.deep.equal({});
    expect(panel(grid).contains(active(grid))).to.equal(true);
    expect(shown(active(grid))).to.equal(true);
    expect(active(grid) === toggleOf(grid)).to.equal(true);
  });

  it('in a floating panel Escape closes the open legend first, then docks the panel', async () => {
    const { grid } = await chartOf({ width: 900, height: 560 }, 50, { placement: 'dialog' });
    const box = () => root(grid).querySelector('.chart-dialog') as HTMLElement | null;
    expect(box() !== null).to.equal(true);
    expect(check(grid, 'floating')).to.equal('bounded');
    toggleOf(grid).click();
    await settled(grid);
    toggleOf(grid).focus();
    key(toggleOf(grid), 'Escape');
    await settled(grid);
    expect(box() !== null).to.equal(true);
    expect(grid.charts[0].placement).to.equal('dialog');
    expect(toggleOf(grid).getAttribute('aria-expanded')).to.equal('false');
    expect(shown(plotOf(grid))).to.equal(true);
    key(toggleOf(grid), 'Escape');
    await settled(grid);
    expect(box() === null).to.equal(true);
    expect(grid.charts[0].placement ?? 'below').to.equal('below');
  });

  it('a floating panel at its smallest size scrolls down to the legend and its button', async () => {
    const { grid } = await chartOf({ width: 900, height: 560 }, 20, { placement: 'dialog' });
    const box = root(grid).querySelector('.chart-dialog') as HTMLElement;
    box.style.width = '18rem';
    box.style.height = '14rem';
    await settled(grid);
    expect(Math.round(box.getBoundingClientRect().height)).to.equal(224);
    expect(check(grid, 'smallest')).to.equal('bounded');
    // The panel is higher than the box that holds it, and the box scrolls to the rest of it.
    expect(box.scrollHeight > box.clientHeight).to.equal(true);
    expect(getComputedStyle(box).overflowY).to.equal('auto');
    expect(box.scrollWidth <= box.clientWidth).to.equal(true);
    box.scrollTop = box.scrollHeight;
    const edge = box.getBoundingClientRect();
    expect(toggleOf(grid).getBoundingClientRect().bottom <= edge.bottom + 0.5).to.equal(true);
    expect(legendOf(grid).getBoundingClientRect().bottom <= edge.bottom + 0.5).to.equal(true);
    // Larger again, it has nothing to scroll and the panel keeps no height from before.
    box.style.width = '40rem';
    box.style.height = '30rem';
    await settled(grid);
    expect(box.scrollHeight <= box.clientHeight + 1).to.equal(true);
    expect(panel(grid).style.minHeight).to.equal('');
  });

  it('a chart with its table in a docked panel of the usual size keeps the height of the dock', async () => {
    const { grid } = await chartOf({ width: 900, height: 640 }, 12, { table: true });
    const dock = panel(grid).parentElement as HTMLElement;
    expect(panel(grid).style.minHeight).to.equal('');
    expect(panel(grid).scrollHeight <= panel(grid).clientHeight + 1).to.equal(true);
    expect(dock.scrollHeight <= dock.clientHeight + 1).to.equal(true);
    expect(shown(part(grid, 'chart-table-wrap'))).to.equal(true);
    expect(plotOf(grid).clientHeight >= 96).to.equal(true);
  });

  it('a file made while the legend is open is the drawing that was on display', async () => {
    const { grid } = await chartOf({ width: 700, height: 560 }, 30);
    expect(check(grid, 'thirty at 700')).to.equal('bounded');
    const size = async () => {
      const blob = (await grid.exportChart('c', { format: 'svg' })) as Blob;
      const file = new DOMParser().parseFromString(await blob.text(), 'image/svg+xml');
      const svg = file.documentElement;
      return [
        svg.getAttribute('width'),
        svg.getAttribute('height'),
        svg.querySelectorAll('path, circle, rect').length,
      ];
    };
    const closed = await size();
    expect(Number(closed[0]) > 480).to.equal(true);
    toggleOf(grid).click();
    await settled(grid);
    expect(shown(plotOf(grid))).to.equal(false);
    expect(await size()).to.deep.equal(closed);
    // Also after the chart was drawn again while it was open.
    grid.updateChart('c', { title: 'Thirty' });
    await settled(grid);
    expect(shown(plotOf(grid))).to.equal(false);
    expect(await size()).to.deep.equal(closed);
  });

  it('uses the message table for the button', async () => {
    const { grid } = await chartOf({ width: 390, height: 560 }, 10);
    grid.messages = { chartLegendAll: 'Alle {count} zeigen', chartLegendLess: 'Diagramm zeigen' };
    await settled(grid);
    expect(toggleOf(grid).textContent).to.equal('Alle 10 zeigen');
    toggleOf(grid).click();
    await settled(grid);
    expect(toggleOf(grid).textContent).to.equal('Diagramm zeigen');
  });

  it('a panel too short for its tools, a row of the legend and the button is made as high as they are', async () => {
    // Three charts beside the rows of a grid 560 pixels high: 12rem each would cut the legend off.
    const { cols, rows, ids } = many(12);
    const grid = await mount({ columns: cols, data: rows }, { width: 900, height: 560 });
    grid.charts = ['a', 'b', 'c'].map((id, at) => ({
      id,
      type: 'line' as const,
      category: 'month',
      series: at === 0 ? ids.slice(0, 2) : ids,
      placement: 'side' as const,
    }));
    await settled(grid);
    const dock = panel(grid, 'a').parentElement as HTMLElement;
    for (const id of ['a', 'b', 'c']) {
      const box = panel(grid, id).getBoundingClientRect();
      expect(legendOf(grid, id).getBoundingClientRect().bottom <= box.bottom + 0.5, id).to.equal(
        true,
      );
      expect(plotOf(grid, id).clientHeight >= 96, id).to.equal(true);
      expect(entries(grid, id).length > 0 && inSight(grid, id) > 0, id).to.equal(true);
      if (id !== 'a') {
        expect(shown(toggleOf(grid, id)), id).to.equal(true);
        expect(toggleOf(grid, id).getBoundingClientRect().bottom <= box.bottom + 0.5, id).to.equal(
          true,
        );
      }
      // Nothing of the panel lies below its own edge.
      expect(panel(grid, id).scrollHeight <= panel(grid, id).clientHeight + 1, id).to.equal(true);
    }
    // The dock scrolls down to the charts that are below, and not across.
    expect(dock.scrollHeight > dock.clientHeight).to.equal(true);
    expect(dock.scrollWidth <= dock.clientWidth).to.equal(true);
    // With room again the panels share it, and none keeps a height from before.
    grid.style.height = '1100px';
    await settled(grid);
    expect(dock.scrollHeight <= dock.clientHeight + 1).to.equal(true);
    const heights = ['a', 'b', 'c'].map((id) =>
      Math.round(panel(grid, id).getBoundingClientRect().height),
    );
    expect(Math.max(...heights) - Math.min(...heights) <= 2, heights.join(' ')).to.equal(true);
    for (const id of ['a', 'b', 'c']) expect(panel(grid, id).style.minHeight, id).to.equal('');
  });

  it('a grid removed right after its legend was opened is released at once', async () => {
    const { cols, rows, ids } = many(10);
    const once = async (): Promise<void> => {
      // Not a fixture: a fixture keeps what it rendered until the test is over.
      const grid = document.createElement('ae-grid') as AeGrid;
      grid.setAttribute('aria-label', 'Test grid');
      grid.style.cssText = 'display:block;width:390px;height:560px';
      Object.assign(grid, {
        columns: cols,
        data: rows,
        charts: [{ id: 'c', type: 'line', category: 'month', series: ids }],
      });
      document.body.appendChild(grid);
      await settled(grid);
      toggleOf(grid).click();
      await settled(grid);
      expect(shown(plotOf(grid))).to.equal(false);
      // Closed with Escape: a drawing is asked for, and the grid is gone before it is made.
      toggleOf(grid).focus();
      key(toggleOf(grid), 'Escape');
      grid.remove();
      await frame();
      await frame();
      await new Promise((resolve) => setTimeout(resolve, 60));
    };
    await once();
    await once();
    const start = await heap();
    for (let i = 0; i < 6; i++) await once();
    const end = await heap();
    const nodes = end.nodes - start.nodes;
    const listeners = end.listeners - start.listeners;
    expect(nodes < 200, `nodes grew by ${nodes}`).to.equal(true);
    expect(listeners < 40, `listeners grew by ${listeners}`).to.equal(true);
  });

  it('passes the accessibility checks with every entry in sight, bounded and open, in light, dark and forced colours', async () => {
    const all = await chartOf(
      { width: 390, height: 700 },
      10,
      {},
      {
        '--ae-grid-chart-height': '350px',
      },
    );
    const bounded = await chartOf({ width: 390, height: 560 }, 10);
    const open = await chartOf({ width: 390, height: 560 }, 10);
    toggleOf(open.grid).click();
    await settled(open.grid);
    const grids = [all.grid, bounded.grid, open.grid];
    const audit = async (what: string) => {
      for (const grid of grids) {
        await settled(grid);
        await expect(grid, what).to.be.accessible();
      }
    };
    await audit('light');
    await media({ colorScheme: 'dark' });
    try {
      await audit('dark');
    } finally {
      await media({ colorScheme: 'light' });
    }
    await media({ forcedColors: 'active' });
    try {
      await audit('forced colours');
      // The button is drawn with a border of the text colour, as the entries are.
      const style = getComputedStyle(toggleOf(bounded.grid));
      expect(style.borderTopWidth).to.equal('1px');
      expect(style.borderTopColor).to.equal(
        getComputedStyle(entries(bounded.grid)[0]).borderTopColor,
      );
      expect(check(all.grid, 'forced, all')).to.equal('all');
      expect(check(bounded.grid, 'forced, bounded')).to.equal('bounded');
      expect(inSight(open.grid)).to.equal(10);
    } finally {
      await media({ forcedColors: 'none' });
    }
  });
});
