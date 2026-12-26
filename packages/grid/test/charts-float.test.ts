import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridChart } from '../src/index';
import { keyPress } from './input';
import { focused, mount, press, root } from './helpers';

// A chart with `placement: 'dialog'` is a floating panel beside the work: a dialog that is not
// modal. It is shown from data without taking the focus, F6 leads into it from the cells and
// out again, and Escape inside it docks the chart and gives the focus back.

const SIZE = { width: 1000, height: 640 };
const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(null)));

async function settled(grid: AeGrid): Promise<void> {
  await grid.whenIdle();
  await frame();
  await frame();
  await grid.whenIdle();
}

const columns = [
  { id: 'name', header: 'Name' },
  { id: 'units', header: 'Units', type: 'number' as const },
  { id: 'price', header: 'Price', type: 'number' as const },
];
const data = Array.from({ length: 40 }, (_, i) => ({
  name: ['Fig', 'Kiwi', 'Lime', 'Plum'][i % 4],
  units: 1 + (i % 7),
  price: 2 + (i % 5),
}));

const panel = (grid: AeGrid, id: string) =>
  root(grid).querySelector<HTMLElement>(`.chart[data-chart-id="${id}"]`) as HTMLElement;
const plotOf = (grid: AeGrid, id: string) =>
  panel(grid, id).querySelector('.chart-plot') as HTMLElement;
const boxOf = (grid: AeGrid, id: string) => panel(grid, id).closest('.chart-dialog');
const placements = (grid: AeGrid) => grid.charts.map((chart) => chart.placement ?? 'below');
const inChart = (grid: AeGrid) =>
  (root(grid).activeElement?.closest('.chart') as HTMLElement | null)?.dataset.chartId ?? '';
const onPlot = (grid: AeGrid, id: string) => root(grid).activeElement === plotOf(grid, id);

const chart = (id: string, placement?: AeGridChart['placement']): AeGridChart => ({
  id,
  category: 'name',
  series: ['units'],
  ...(placement ? { placement } : {}),
});

async function gridOf(charts: AeGridChart[]): Promise<AeGrid> {
  const grid = await mount({ columns, data, charts }, SIZE);
  await settled(grid);
  return grid;
}

describe('ae-grid charts: the floating panel', () => {
  let outside: HTMLButtonElement;
  beforeEach(() => {
    outside = document.createElement('button');
    outside.textContent = 'Outside';
    document.body.prepend(outside);
  });
  afterEach(() => outside.remove());

  it('is a dialog that is not modal: shown from data, it takes no focus and nothing is inert', async () => {
    outside.focus();
    const grid = await gridOf([chart('f', 'dialog')]);
    const box = boxOf(grid, 'f') as HTMLElement;
    expect(box.getAttribute('role')).to.equal('dialog');
    expect(box.getAttribute('aria-modal')).to.equal('false');
    expect(box.matches(':popover-open')).to.equal(true);
    expect(
      root(grid).getElementById(box.getAttribute('aria-labelledby') ?? '')?.textContent,
    ).to.equal('Units by Name');
    expect(
      root(grid).getElementById(box.getAttribute('aria-describedby') ?? '')?.textContent,
    ).to.equal(
      'A floating panel beside the grid. F6 moves between the grid and floating charts. Escape docks the chart.',
    );
    // The focus is where it was, and the page is in use: nothing is inert.
    expect(document.activeElement === outside).to.equal(true);
    expect(grid.matches(':not([inert])') && !grid.closest('[inert]')).to.equal(true);
    expect(root(grid).querySelectorAll('[inert]').length).to.equal(0);
    // A cell takes the focus and the keyboard while the chart floats.
    grid.focusCell(0, 'name');
    expect(focused(grid)).to.deep.equal([2, 1]);
    press(grid, 'ArrowDown');
    expect(focused(grid)).to.deep.equal([3, 1]);
    // Escape on a cell is not for the panel: the chart keeps floating.
    press(grid, 'Escape');
    await settled(grid);
    expect(placements(grid)).to.deep.equal(['dialog']);
    expect(boxOf(grid, 'f') === box).to.equal(true);
    // The description follows the messages.
    grid.messages = { chartFloatHint: 'Floats' };
    await settled(grid);
    expect(
      root(grid).getElementById(box.getAttribute('aria-describedby') ?? '')?.textContent,
    ).to.equal('Floats');
  });

  it('F6 on a cell leads into the floating charts in their order and back to the cell', async () => {
    const grid = await gridOf([chart('a', 'dialog'), chart('b'), chart('c', 'dialog')]);
    grid.focusCell(3, 'units');
    expect(focused(grid)).to.deep.equal([5, 2]);
    // A real key press, through the grid's own key handling.
    await keyPress('F6');
    expect(onPlot(grid, 'a')).to.equal(true);
    await keyPress('F6');
    expect(onPlot(grid, 'c')).to.equal(true);
    // After the last floating chart: the cell the keyboard was on. The docked chart is no stop.
    await keyPress('F6');
    expect(inChart(grid)).to.equal('');
    expect(focused(grid)).to.deep.equal([5, 2]);
    // Shift+F6 goes the other way round.
    await keyPress('Shift+F6');
    expect(onPlot(grid, 'c')).to.equal(true);
    await keyPress('Shift+F6');
    expect(onPlot(grid, 'a')).to.equal(true);
    await keyPress('Shift+F6');
    expect(focused(grid)).to.deep.equal([5, 2]);
    // From a control inside the panel as well as from its plot.
    await keyPress('F6');
    (panel(grid, 'a').querySelector('.chart-tools select') as HTMLElement).focus();
    expect(inChart(grid)).to.equal('a');
    await keyPress('F6');
    expect(onPlot(grid, 'c')).to.equal(true);
    expect(placements(grid)).to.deep.equal(['dialog', 'below', 'dialog']);
  });

  it('F6 is left alone where no chart floats, and with other modifiers', async () => {
    const grid = await gridOf([chart('b'), chart('s', 'side')]);
    grid.focusCell(0, 'name');
    // Not handled: the event is not cancelled, the focus stays.
    expect(press(grid, 'F6')).to.equal(true);
    expect(focused(grid)).to.deep.equal([2, 1]);
    plotOf(grid, 'b').focus();
    expect(press(grid, 'F6')).to.equal(true);
    expect(onPlot(grid, 'b')).to.equal(true);
    grid.updateChart('s', { placement: 'dialog' });
    await settled(grid);
    grid.focusCell(0, 'name');
    expect(press(grid, 'F6', { ctrlKey: true })).to.equal(true);
    expect(press(grid, 'F6', { altKey: true })).to.equal(true);
    expect(press(grid, 'F6', { metaKey: true })).to.equal(true);
    expect(focused(grid)).to.deep.equal([2, 1]);
    expect(press(grid, 'F6')).to.equal(false);
    expect(onPlot(grid, 's')).to.equal(true);
    // Inside the panel the same modifiers are left alone too.
    expect(press(grid, 'F6', { ctrlKey: true })).to.equal(true);
    expect(press(grid, 'Escape', { ctrlKey: true })).to.equal(true);
    expect(press(grid, 'Escape', { shiftKey: true })).to.equal(true);
    expect(onPlot(grid, 's')).to.equal(true);
    expect(placements(grid)).to.deep.equal(['below', 'dialog']);
  });

  it('Escape inside docks the chart and returns the focus to the cell it came from', async () => {
    const grid = await gridOf([chart('f', 'dialog')]);
    grid.focusCell(2, 'price');
    await keyPress('F6');
    expect(onPlot(grid, 'f')).to.equal(true);
    await keyPress('Escape');
    await settled(grid);
    expect(placements(grid)).to.deep.equal(['below']);
    expect(root(grid).querySelectorAll('.chart-dialog').length).to.equal(0);
    expect(panel(grid, 'f').parentElement?.getAttribute('part')).to.equal('chart-dock');
    expect(inChart(grid)).to.equal('');
    expect(focused(grid)).to.deep.equal([4, 3]);
    // It docks where it was docked before: beside the rows, then floating, then beside again.
    grid.updateChart('f', { placement: 'side' });
    await settled(grid);
    grid.updateChart('f', { placement: 'dialog' });
    await settled(grid);
    await keyPress('F6');
    await keyPress('Escape');
    await settled(grid);
    expect(placements(grid)).to.deep.equal(['side']);
    expect(focused(grid)).to.deep.equal([4, 3]);
  });

  it('Escape returns the focus to a control of the page it came from', async () => {
    const grid = await gridOf([chart('f', 'dialog')]);
    outside.focus();
    // The panel is reached from the page (a click, the Tab key): the focus moves from the button.
    plotOf(grid, 'f').focus();
    expect(onPlot(grid, 'f')).to.equal(true);
    // Moving inside the panel does not change where the focus came from.
    (panel(grid, 'f').querySelector('.chart-tools select') as HTMLElement).focus();
    await keyPress('Escape');
    await settled(grid);
    expect(placements(grid)).to.deep.equal(['below']);
    expect(document.activeElement === outside).to.equal(true);
    // A control that is gone by then: the focus stays with the chart.
    grid.updateChart('f', { placement: 'dialog' });
    await settled(grid);
    const gone = document.createElement('button');
    document.body.prepend(gone);
    gone.focus();
    plotOf(grid, 'f').focus();
    gone.remove();
    await keyPress('Escape');
    await settled(grid);
    expect(placements(grid)).to.deep.equal(['below']);
    expect(onPlot(grid, 'f')).to.equal(true);
  });

  it('detached with its own control, the chart keeps the focus, and Escape leaves it on the chart', async () => {
    const grid = await gridOf([chart('f')]);
    const place = [
      ...panel(grid, 'f').querySelectorAll<HTMLSelectElement>('.chart-tools select'),
    ].find((select) =>
      [...select.options].some((option) => option.value === 'dialog'),
    ) as HTMLSelectElement;
    place.focus();
    place.value = 'dialog';
    place.dispatchEvent(new Event('change', { bubbles: true }));
    await settled(grid);
    expect(placements(grid)).to.deep.equal(['dialog']);
    expect(boxOf(grid, 'f') !== null).to.equal(true);
    expect(root(grid).activeElement === place).to.equal(true);
    // Escape first serves the points of the plot, then the panel.
    plotOf(grid, 'f').focus();
    await keyPress('ArrowRight');
    expect(plotOf(grid, 'f').hasAttribute('aria-activedescendant')).to.equal(true);
    await keyPress('Escape');
    await settled(grid);
    expect(plotOf(grid, 'f').hasAttribute('aria-activedescendant')).to.equal(false);
    expect(placements(grid)).to.deep.equal(['dialog']);
    await keyPress('Escape');
    await settled(grid);
    expect(placements(grid)).to.deep.equal(['below']);
    expect(onPlot(grid, 'f')).to.equal(true);
  });

  it('a floating chart that is removed while the keyboard is in it gives the focus to the cell', async () => {
    const grid = await gridOf([chart('f', 'dialog'), chart('g', 'dialog')]);
    grid.focusCell(1, 'name');
    await keyPress('F6');
    expect(onPlot(grid, 'f')).to.equal(true);
    grid.removeChart('f');
    await settled(grid);
    expect(focused(grid)).to.deep.equal([3, 1]);
    // The one that is left is the first and the last.
    await keyPress('F6');
    expect(onPlot(grid, 'g')).to.equal(true);
    await keyPress('F6');
    expect(focused(grid)).to.deep.equal([3, 1]);
  });
});
