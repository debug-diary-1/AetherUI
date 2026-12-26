/**
 * Problems found by an evaluation of the grid on real data: the searchable dropdown editor, the
 * accessible names and colors an automated scan reported, the name of a rating, header tooltips
 * and the order of header cells in the document. Each test fails on the grid as it was evaluated.
 *
 * Names, descriptions and states are read from the browser's accessibility tree
 * (`accessibleNode`), not from attributes, and every state a test puts the grid in is scanned in
 * light, dark and forced colors.
 */
import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridColumn, AeGridFindEventDetail } from '../src/index';
import { SCHEMES, accessibleNode, contrast, resetScheme, scan, useScheme } from './accessibility';
import { mount, people, peopleColumns, press, root, viewport } from './helpers';
import { keyPress, mouseClick, pause, touchEnd, touchStart } from './input';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The scan of the grid as it is now, in each color scheme, with and without theme colors. */
async function scanEverywhere(grid: AeGrid, what: string): Promise<void> {
  try {
    for (const scheme of SCHEMES) {
      for (const themed of scheme === 'forced' ? [false] : [false, true]) {
        await useScheme(grid, scheme, themed);
        expect(await scan(grid), `${what}, ${scheme}${themed ? ', themed' : ''}`).to.deep.equal([]);
      }
    }
  } finally {
    await resetScheme(grid);
  }
}

// ---------------------------------------------------------------- the dropdown editor

const input = (grid: AeGrid) =>
  root(grid).querySelector('[part="editor"] [part="editor-input"]') as HTMLInputElement;
const listbox = (grid: AeGrid) => root(grid).querySelector('[role="listbox"]') as HTMLElement;
const options = (grid: AeGrid) =>
  [...root(grid).querySelectorAll<HTMLElement>('[role="option"]')].sort(
    (a, b) => Number(a.getAttribute('aria-posinset')) - Number(b.getAttribute('aria-posinset')),
  );
const labels = (grid: AeGrid) =>
  options(grid).map((option) => option.querySelector('.editor-option-label')?.textContent ?? '');
const status = (grid: AeGrid) =>
  root(grid).querySelector('[part="editor-list-status"]') as HTMLElement;
const activeOption = (grid: AeGrid) => {
  const id = input(grid).getAttribute('aria-activedescendant');
  return id ? (root(grid).getElementById(id) as HTMLElement | null) : null;
};
const activeLabel = (grid: AeGrid) =>
  activeOption(grid)?.querySelector('.editor-option-label')?.textContent ?? null;
/** Labels of the options the browser reports as selected. */
async function selectedLabels(grid: AeGrid): Promise<string[]> {
  const out: string[] = [];
  for (const option of options(grid)) {
    const node = await accessibleNode(option);
    if (node.states.selected === true) {
      out.push(option.querySelector('.editor-option-label')?.textContent ?? '');
    }
  }
  return out;
}
/** Labels of the options that show the check mark of a taken choice. */
const checked = (grid: AeGrid) =>
  options(grid)
    .filter((option) => getComputedStyle(option, '::before').content.includes('✓'))
    .map((option) => option.querySelector('.editor-option-label')?.textContent ?? '');

function type(grid: AeGrid, text: string): void {
  const control = input(grid);
  control.value = text;
  control.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
}

const COUNTRIES = [
  { value: 'NO', label: 'Norway', description: 'Kingdom', group: 'Nordic', tone: 'positive' },
  { value: 'SE', label: 'Sweden', description: 'Kingdom', group: 'Nordic' },
  { value: 'DK', label: 'Denmark', group: 'Nordic' },
  { value: 'DE', label: 'Germany', description: 'Federal republic', group: 'Central' },
  { value: 'CH', label: 'Switzerland', group: 'Central' },
  { value: 'SZ', label: 'Eswatini' },
];

interface Pick {
  id: string;
  country: string | null;
  tags: string[] | null;
}

async function mountPicks(rows: Pick[], extra: Record<string, unknown> = {}): Promise<AeGrid> {
  const columns: AeGridColumn[] = [
    { id: 'id', header: 'ID', width: 60 },
    {
      id: 'country',
      header: 'Country',
      width: 160,
      editable: true,
      editor: { kind: 'richSelect', options: COUNTRIES as never },
    },
    {
      id: 'tags',
      header: 'Tags',
      width: 200,
      editable: true,
      editor: { kind: 'richSelect', multiple: true, options: COUNTRIES as never },
    },
  ];
  return mount(
    { columns, data: rows, rowId: 'id', editMode: 'apply', ...extra },
    { width: 700, height: 420 },
  );
}

describe('ae-grid evaluation fixes: the searchable dropdown', () => {
  /** A label whose telling part stands after the 200 characters the list shows. */
  const long = (i: number) => `Choice ${i} ${'lorem ipsum dolor '.repeat(14)}Marker${i}X end`;

  it('lists a choice for text that stands after the 200th character of its label', async () => {
    const choices: Array<{ value: number | string; label?: string }> = [];
    for (let i = 0; i < 40; i++) choices.push({ value: i, label: long(i) });
    // A choice without a label is searched by its value, and a short one is as before.
    choices.push({ value: `${'value text '.repeat(30)}ValueTail` });
    choices.push({ value: 'short', label: 'Short marker7x' });
    const data = [{ id: 'a', pick: 3 as number | string }];
    const grid = await mount(
      {
        columns: [
          { id: 'id', header: 'ID', width: 60 },
          {
            id: 'pick',
            header: 'Pick',
            width: 300,
            editable: true,
            editor: { kind: 'richSelect', options: choices as never },
          },
        ] as AeGridColumn[],
        data,
        rowId: 'id',
        editMode: 'apply',
      },
      { width: 700, height: 420 },
    );
    expect(long(7).indexOf('Marker7X')).to.be.greaterThan(200);
    grid.startEditing(0, 'pick');
    // Case is ignored, as for the part that is shown.
    type(grid, 'marker7x');
    expect(labels(grid)).to.deep.equal([long(7).slice(0, 200), 'Short marker7x']);
    expect(options(grid)[0].getAttribute('aria-setsize')).to.equal('2');
    // The first match is the active choice.
    expect(activeLabel(grid)).to.equal(long(7).slice(0, 200));
    // Text that is in every long label, far behind the cut.
    type(grid, 'x END');
    expect(options(grid)[0].getAttribute('aria-setsize')).to.equal('40');
    type(grid, 'valuetail');
    expect(labels(grid).length).to.equal(1);
    expect(labels(grid)[0].startsWith('value text value text')).to.equal(true);
    type(grid, 'Marker21X');
    expect(labels(grid)).to.deep.equal([long(21).slice(0, 200)]);
    press(grid, 'Enter');
    expect(data[0].pick).to.equal(21);
  });

  it('filters a list that takes longer than one stretch without showing half of it', async () => {
    const choices: Array<{ value: number; label: string }> = [];
    for (let i = 0; i < 3000; i++) choices.push({ value: i, label: long(i) });
    const data = [{ id: 'a', pick: null as number | null }];
    const grid = await mount(
      {
        columns: [
          { id: 'id', header: 'ID', width: 60 },
          {
            id: 'pick',
            header: 'Pick',
            width: 300,
            editable: true,
            editor: { kind: 'richSelect', options: choices as never },
          },
        ] as AeGridColumn[],
        data,
        rowId: 'id',
        editMode: 'apply',
      },
      { width: 700, height: 420 },
    );
    grid.startEditing(0, 'pick');
    type(grid, 'marker29');
    // Marker29X, Marker290X to Marker299X and Marker2900X to Marker2999X.
    const before = labels(grid);
    expect(options(grid)[0].getAttribute('aria-setsize')).to.equal('111');
    expect(activeLabel(grid)).to.equal(long(29).slice(0, 200));
    expect(listbox(grid).hasAttribute('aria-busy')).to.equal(false);
    // A clock that says every look at it is 20 ms later: each stretch of the pass ends at its
    // first look, as it does on a list that is too large for one stretch.
    const real = performance.now;
    let clock = 0;
    performance.now = () => (clock += 20);
    try {
      type(grid, 'marker12');
      // Not done. The list is the one it was, says that it is working, and has no active
      // choice: nothing of the new pass shows before all of it does.
      expect(listbox(grid).getAttribute('aria-busy')).to.equal('true');
      expect(labels(grid)).to.deep.equal(before);
      expect(options(grid)[0].getAttribute('aria-setsize')).to.equal('111');
      expect(activeOption(grid)).to.equal(null);
      expect(status(grid).hidden).to.equal(true);
      // The arrow keys wait for the choices.
      press(grid, 'ArrowDown');
      expect(activeOption(grid)).to.equal(null);
      // Text typed meanwhile ends that pass: its matches are never shown.
      type(grid, 'Marker123');
      expect(labels(grid)).to.deep.equal(before);
      const shown = new Set<string>();
      for (let i = 0; i < 400 && listbox(grid).hasAttribute('aria-busy'); i++) {
        shown.add(options(grid)[0]?.getAttribute('aria-setsize') ?? 'none');
        await wait(2);
      }
      // 111 choices until all 11 are there, and never a number in between.
      expect([...shown]).to.deep.equal(['111']);
    } finally {
      performance.now = real;
    }
    const expected = choices
      .filter((choice) => choice.label.toLowerCase().includes('marker123'))
      .map((choice) => choice.label.slice(0, 200));
    // Marker123X and Marker1230X to Marker1239X.
    expect(expected.length).to.equal(11);

    // whenIdle() is a way to wait for such a pass.
    performance.now = () => (clock += 20);
    try {
      type(grid, 'marker29');
      expect(listbox(grid).getAttribute('aria-busy')).to.equal('true');
      await grid.whenIdle();
      expect(listbox(grid).hasAttribute('aria-busy')).to.equal(false);
      expect(options(grid)[0].getAttribute('aria-setsize')).to.equal('111');
      type(grid, 'Marker123');
      await grid.whenIdle();
    } finally {
      performance.now = real;
    }
    expect(listbox(grid).hasAttribute('aria-busy')).to.equal(false);
    expect(options(grid)[0].getAttribute('aria-setsize')).to.equal('11');
    expect(labels(grid)).to.deep.equal(expected);
    expect(status(grid).hidden).to.equal(true);
    expect(activeLabel(grid)).to.equal(expected[0]);
    press(grid, 'Enter');
    expect(data[0].pick).to.equal(123);
  });

  it('says that it is working when a pass takes long, and "No matches" only when it is over', async () => {
    const choices: Array<{ value: number; label: string }> = [];
    for (let i = 0; i < 2000; i++) choices.push({ value: i, label: long(i) });
    const grid = await mount(
      {
        columns: [
          { id: 'id', header: 'ID', width: 60 },
          {
            id: 'pick',
            header: 'Pick',
            width: 300,
            editable: true,
            editor: { kind: 'richSelect', options: choices as never },
          },
        ] as AeGridColumn[],
        data: [{ id: 'a', pick: null }],
        rowId: 'id',
        editMode: 'apply',
      },
      { width: 700, height: 420 },
    );
    grid.startEditing(0, 'pick');
    type(grid, 'nothing has this');
    expect(options(grid).length).to.equal(0);
    expect(status(grid).textContent).to.equal('No matches');
    // Stand-ins for the clock and for the timer of the note: the pass pauses at every look,
    // and the note's delay is over when the test says so.
    const real = performance.now;
    const realTimeout = window.setTimeout;
    let clock = 0;
    let note: (() => void) | null = null;
    performance.now = () => (clock += 20);
    window.setTimeout = ((handler: () => void, delay?: number, ...rest: unknown[]) => {
      if (delay === 150) {
        note = handler;
        return -1;
      }
      return realTimeout(handler, delay, ...rest);
    }) as typeof window.setTimeout;
    try {
      type(grid, 'also not there');
      // Still looking: not "No matches" yet, though the list is empty.
      expect(listbox(grid).getAttribute('aria-busy')).to.equal('true');
      expect(status(grid).hidden).to.equal(true);
      expect(typeof note).to.equal('function');
      (note as unknown as () => void)();
      expect(status(grid).hidden).to.equal(false);
      expect(status(grid).textContent).to.equal('Loading…');
      for (let i = 0; i < 400 && listbox(grid).hasAttribute('aria-busy'); i++) await wait(2);
    } finally {
      performance.now = real;
      window.setTimeout = realTimeout;
    }
    expect(listbox(grid).hasAttribute('aria-busy')).to.equal(false);
    expect(status(grid).hidden).to.equal(false);
    expect(status(grid).textContent).to.equal('No matches');
  });

  it('names a choice by the text it shows, with its group as the description', async () => {
    const grid = await mountPicks([{ id: 'a', country: 'SE', tags: ['DK'] }]);
    grid.startEditing(0, 'country');
    press(grid, 'ArrowDown');
    await wait(20);
    const read = async () => {
      const out: Array<[string, string, string]> = [];
      for (const option of options(grid)) {
        const node = await accessibleNode(option);
        out.push([node.role, node.name, node.description]);
      }
      return out;
    };
    const expected = [
      ['option', 'Norway Kingdom', 'Nordic'],
      ['option', 'Sweden Kingdom', 'Nordic'],
      ['option', 'Denmark', 'Nordic'],
      ['option', 'Germany Federal republic', 'Central'],
      ['option', 'Switzerland', 'Central'],
      ['option', 'Eswatini', ''],
    ];
    expect(await read()).to.deep.equal(expected);
    // The name is the text of the row, piece by piece in the order it is shown.
    for (const option of options(grid)) {
      const shown = option.innerText.split('\n').join(' ');
      expect((await accessibleNode(option)).name).to.equal(shown);
    }
    await scanEverywhere(grid, 'one choice, list open');
    press(grid, 'Escape');
    press(grid, 'Escape');
    grid.startEditing(0, 'tags');
    press(grid, 'ArrowDown');
    await wait(20);
    expect(await read()).to.deep.equal(expected);
    await scanEverywhere(grid, 'several choices, list open');
  });

  it('marks the active choice selected while arrowing', async () => {
    const grid = await mountPicks([
      { id: 'a', country: 'SE', tags: null },
      { id: 'b', country: null, tags: null },
    ]);
    grid.startEditing(0, 'country');
    press(grid, 'ArrowDown');
    // Opened on the chosen value.
    expect(activeLabel(grid)).to.equal('Sweden');
    expect(await selectedLabels(grid)).to.deep.equal(['Sweden']);
    expect(checked(grid)).to.deep.equal(['Sweden']);
    press(grid, 'ArrowDown');
    expect(activeLabel(grid)).to.equal('Denmark');
    // The choice the arrow keys are on is the selected one, and the only one.
    expect(await selectedLabels(grid)).to.deep.equal(['Denmark']);
    expect((await accessibleNode(input(grid))).role).to.equal('combobox');
    // The check mark stays with the value the cell holds.
    expect(checked(grid)).to.deep.equal(['Sweden']);
    press(grid, 'ArrowUp');
    press(grid, 'ArrowUp');
    expect(activeLabel(grid)).to.equal('Norway');
    expect(await selectedLabels(grid)).to.deep.equal(['Norway']);
    press(grid, 'PageDown');
    expect(activeLabel(grid)).to.equal('Eswatini');
    expect(await selectedLabels(grid)).to.deep.equal(['Eswatini']);
    await scanEverywhere(grid, 'one choice, arrowed away from the value');
    // Typing: the first match is the active choice, and it is the selected one.
    type(grid, 'er');
    expect(labels(grid)).to.deep.equal(['Germany', 'Switzerland']);
    expect(activeLabel(grid)).to.equal('Germany');
    expect(await selectedLabels(grid)).to.deep.equal(['Germany']);
    press(grid, 'ArrowDown');
    expect(await selectedLabels(grid)).to.deep.equal(['Switzerland']);
    press(grid, 'Escape');
    press(grid, 'Escape');

    // A cell without a value: the first ArrowDown opens the list on its first choice, ArrowUp
    // on its last, and Alt+ArrowDown opens it only.
    grid.startEditing(1, 'country');
    expect(input(grid).value).to.equal('');
    press(grid, 'ArrowDown');
    expect(input(grid).getAttribute('aria-expanded')).to.equal('true');
    expect(activeLabel(grid)).to.equal('Norway');
    expect(await selectedLabels(grid)).to.deep.equal(['Norway']);
    expect(checked(grid)).to.deep.equal([]);
    press(grid, 'Escape');
    press(grid, 'ArrowUp');
    expect(activeLabel(grid)).to.equal('Eswatini');
    expect(await selectedLabels(grid)).to.deep.equal(['Eswatini']);
    press(grid, 'Escape');
    press(grid, 'ArrowDown', { altKey: true });
    expect(input(grid).getAttribute('aria-expanded')).to.equal('true');
    expect(activeOption(grid)).to.equal(null);
    expect(await selectedLabels(grid)).to.deep.equal([]);
  });

  it('opens on a choice when the choices come from the page', async () => {
    const grid = await mount(
      {
        columns: [
          { id: 'id', header: 'ID', width: 60 },
          {
            id: 'country',
            header: 'Country',
            width: 160,
            editable: true,
            editor: { kind: 'richSelect', asyncOptions: true },
          },
        ] as AeGridColumn[],
        data: [{ id: 'a', country: null }],
        rowId: 'id',
        editMode: 'apply',
      },
      { width: 700, height: 420 },
    );
    const request = () =>
      new Promise<string>((resolve) =>
        grid.addEventListener(
          'ae-grid-editor-options-request',
          (event) => resolve((event as CustomEvent<{ requestId: string }>).detail.requestId),
          { once: true },
        ),
      );
    grid.startEditing(0, 'country');
    let asked = request();
    press(grid, 'ArrowDown');
    // Nothing to be on yet.
    expect(activeOption(grid)).to.equal(null);
    expect(grid.provideEditorOptions(await asked, COUNTRIES as never)).to.equal(true);
    expect(activeLabel(grid)).to.equal('Norway');
    expect(await selectedLabels(grid)).to.deep.equal(['Norway']);
    press(grid, 'Escape');
    asked = request();
    press(grid, 'ArrowUp');
    expect(grid.provideEditorOptions(await asked, COUNTRIES as never)).to.equal(true);
    expect(activeLabel(grid)).to.equal('Eswatini');
    expect(await selectedLabels(grid)).to.deep.equal(['Eswatini']);
    await scanEverywhere(grid, 'choices from the page');
  });

  it('opens a list of several values on a choice; the chosen ones are the selected ones', async () => {
    const data: Pick[] = [{ id: 'a', country: 'SE', tags: ['DK', 'CH'] }];
    const grid = await mountPicks(data);
    grid.startEditing(0, 'tags');
    expect(input(grid).getAttribute('aria-expanded')).to.equal('false');
    press(grid, 'ArrowDown');
    expect(input(grid).getAttribute('aria-expanded')).to.equal('true');
    // The first row is the heading "Nordic"; the first choice is under it.
    expect(activeLabel(grid)).to.equal('Norway');
    const combo = await accessibleNode(input(grid));
    expect(combo.role).to.equal('combobox');
    expect(listbox(grid).getAttribute('aria-multiselectable')).to.equal('true');
    // Selected means chosen here: a list of several values has more than one of them, and
    // the active choice is the one the field points at.
    expect(await selectedLabels(grid)).to.deep.equal(['Denmark', 'Switzerland']);
    expect(checked(grid)).to.deep.equal(['Denmark', 'Switzerland']);
    press(grid, 'ArrowDown');
    expect(activeLabel(grid)).to.equal('Sweden');
    expect(await selectedLabels(grid)).to.deep.equal(['Denmark', 'Switzerland']);
    // Enter takes the active choice; it is selected from then on.
    press(grid, 'Enter');
    expect(await selectedLabels(grid)).to.deep.equal(['Sweden', 'Denmark', 'Switzerland']);
    expect(activeLabel(grid)).to.equal('Sweden');
    await scanEverywhere(grid, 'several choices, arrowed');
    press(grid, 'Escape');
    // ArrowUp opens on the last choice.
    press(grid, 'ArrowUp');
    expect(activeLabel(grid)).to.equal('Eswatini');
    press(grid, 'Escape');
    press(grid, 'Enter');
    expect(data[0].tags).to.deep.equal(['DK', 'CH', 'SE']);
  });
});

/**
 * Choosing with the pointer. The keyboard tests above cannot tell whether a choice can still be
 * pressed: the names, the selected marking and the filter pass all changed what an option
 * element is, and a press goes through the browser's hit test, the focus and the click that
 * follows. These go through the browser's input, as a person's press does.
 */
describe('ae-grid evaluation fixes: the searchable dropdown with the pointer', () => {
  const CURRENCIES = [
    { value: 'Norway', description: 'NOK', group: 'Nordic', tone: 'info' },
    { value: 'Sweden', description: 'SEK', group: 'Nordic', tone: 'info' },
    { value: 'Germany', description: 'EUR', group: 'Central', tone: 'positive' },
    { value: 'Austria', description: 'EUR', group: 'Central', tone: 'positive' },
  ];
  interface Task {
    id: string;
    plain: string;
    country: string;
    tags: string[];
  }
  const tasks = (): Task[] => [
    { id: 'a', plain: 'Norway', country: 'Norway', tags: [] },
    { id: 'b', plain: 'Germany', country: 'Germany', tags: ['red'] },
    { id: 'c', plain: 'Sweden', country: 'Sweden', tags: [] },
  ];
  const mountTasks = (data: Task[]) =>
    mount(
      {
        columns: [
          { id: 'id', header: 'ID', width: 60 },
          {
            id: 'plain',
            header: 'Plain',
            width: 130,
            editable: true,
            editor: { kind: 'richSelect', required: true, options: CURRENCIES.map((c) => c.value) },
          },
          {
            id: 'country',
            header: 'Country',
            width: 130,
            editable: true,
            editor: { kind: 'richSelect', required: true, options: CURRENCIES as never },
          },
          {
            id: 'tags',
            header: 'Tags',
            width: 200,
            editable: true,
            editor: { kind: 'richSelect', multiple: true, options: ['red', 'green', 'blue'] },
          },
        ] as AeGridColumn[],
        data,
        rowId: 'id',
        editMode: 'apply',
      },
      { width: 700, height: 420 },
    );
  const editing = (grid: AeGrid) => root(grid).querySelector('[part="editor"]') !== null;
  /** Type into the editor with real key presses, replacing what it holds. */
  async function retype(text: string): Promise<void> {
    await keyPress('Control+a');
    for (const key of text) await keyPress(key);
  }
  const optionNamed = (grid: AeGrid, label: string) =>
    options(grid).find(
      (option) => option.querySelector('.editor-option-label')?.textContent === label,
    ) as HTMLElement;
  /** A real press of the mouse button in the middle of an element, or `inset` from its start. */
  async function pressOn(element: HTMLElement, inset?: number): Promise<void> {
    const rect = element.getBoundingClientRect();
    await mouseClick(rect.left + (inset ?? rect.width / 2), rect.top + rect.height / 2);
  }

  it('takes the choice that is pressed after a typed search', async () => {
    const data = tasks();
    const grid = await mountTasks(data);
    grid.startEditing(1, 'plain');
    await retype('aus');
    expect(labels(grid)).to.deep.equal(['Austria']);
    await pressOn(optionNamed(grid, 'Austria'));
    await grid.whenIdle();
    expect(data.map((row) => row.plain)).to.deep.equal(['Norway', 'Austria', 'Sweden']);
    expect(editing(grid)).to.equal(false);
  });

  it('takes a pressed choice that has a description and a group, wherever it is pressed', async () => {
    const data = tasks();
    const grid = await mountTasks(data);
    // In the middle, which is the second text.
    grid.startEditing(1, 'country');
    await retype('aus');
    expect(labels(grid)).to.deep.equal(['Austria']);
    const middle = optionNamed(grid, 'Austria');
    const rect = middle.getBoundingClientRect();
    const hit = root(grid).elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    expect(hit?.className).to.equal('editor-option-description');
    await pressOn(middle);
    await grid.whenIdle();
    expect(data.map((row) => row.country)).to.deep.equal(['Norway', 'Austria', 'Sweden']);
    expect(editing(grid)).to.equal(false);
    // On the label, in a list that was opened and not searched.
    grid.startEditing(2, 'country');
    await keyPress('Alt+ArrowDown');
    expect(labels(grid).length).to.equal(4);
    await pressOn(optionNamed(grid, 'Norway').querySelector('.editor-option-label') as HTMLElement);
    await grid.whenIdle();
    expect(data.map((row) => row.country)).to.deep.equal(['Norway', 'Austria', 'Norway']);
    expect(editing(grid)).to.equal(false);
  });

  it('adds and removes pressed choices of several values, and keeps the list open', async () => {
    const data = tasks();
    const grid = await mountTasks(data);
    grid.startEditing(1, 'tags');
    await retype('gr');
    expect(labels(grid)).to.deep.equal(['green']);
    await pressOn(optionNamed(grid, 'green'));
    // Still editing, the search is over, and the list shows what is chosen.
    expect(editing(grid)).to.equal(true);
    expect(input(grid).value).to.equal('');
    expect(root(grid).activeElement ?? document.activeElement).to.equal(input(grid));
    expect(labels(grid)).to.deep.equal(['red', 'green', 'blue']);
    expect(await selectedLabels(grid)).to.deep.equal(['red', 'green']);
    await pressOn(optionNamed(grid, 'blue'));
    await pressOn(optionNamed(grid, 'red'));
    expect(await selectedLabels(grid)).to.deep.equal(['green', 'blue']);
    expect(data[1].tags).to.deep.equal(['red']);
    // A press elsewhere commits.
    await pressOn(grid.getCellElement(0, 'id') as HTMLElement);
    await grid.whenIdle();
    expect(editing(grid)).to.equal(false);
    expect(data[1].tags).to.deep.equal(['green', 'blue']);
  });

  it('takes the choice that is pressed while a long search is still running, and after it', async () => {
    const long = (i: number) => `Choice ${i} ${'lorem ipsum dolor '.repeat(14)}Marker${i}X end`;
    const choices: Array<{ value: number; label: string }> = [];
    for (let i = 0; i < 3000; i++) choices.push({ value: i, label: long(i) });
    const data = [
      { id: 'a', pick: null as number | null },
      { id: 'b', pick: null as number | null },
    ];
    const grid = await mount(
      {
        columns: [
          { id: 'id', header: 'ID', width: 60 },
          {
            id: 'pick',
            header: 'Pick',
            width: 300,
            editable: true,
            editor: { kind: 'richSelect', options: choices as never },
          },
        ] as AeGridColumn[],
        data,
        rowId: 'id',
        editMode: 'apply',
      },
      { width: 700, height: 420 },
    );
    // After: the pass went on in later tasks and is over when the button goes down.
    grid.startEditing(0, 'pick');
    const real = performance.now;
    let clock = 0;
    performance.now = () => (clock += 20);
    try {
      type(grid, 'marker12');
      expect(listbox(grid).getAttribute('aria-busy')).to.equal('true');
      await grid.whenIdle();
    } finally {
      performance.now = real;
    }
    expect(options(grid)[0].getAttribute('aria-setsize')).to.equal('111');
    await pressOn(options(grid)[1], 30);
    await grid.whenIdle();
    // Marker12X, then Marker120X.
    expect(data[0].pick).to.equal(120);
    expect(editing(grid)).to.equal(false);

    // While: the list still shows the choices of the search before, and the one that is
    // pressed is the one that is taken. (The events of a press, dispatched here: a press
    // through the browser arrives when the pass is long over.)
    grid.startEditing(1, 'pick');
    type(grid, 'marker29');
    expect(options(grid)[0].getAttribute('aria-setsize')).to.equal('111');
    performance.now = () => (clock += 20);
    try {
      type(grid, 'marker12');
      expect(listbox(grid).getAttribute('aria-busy')).to.equal('true');
      const shown = options(grid)[1];
      expect(shown.querySelector('.editor-option-label')?.textContent).to.equal(
        long(290).slice(0, 200),
      );
      for (const name of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
        const Kind = name.startsWith('pointer') ? PointerEvent : MouseEvent;
        shown.dispatchEvent(new Kind(name, { bubbles: true, composed: true, cancelable: true }));
      }
      await grid.whenIdle();
    } finally {
      performance.now = real;
    }
    expect(data[1].pick).to.equal(290);
    expect(editing(grid)).to.equal(false);
  });

  it('takes the choice that is tapped', async () => {
    const data = tasks();
    const grid = await mountTasks(data);
    grid.startEditing(1, 'country');
    type(grid, 'aus');
    expect(labels(grid)).to.deep.equal(['Austria']);
    const rect = optionNamed(grid, 'Austria').getBoundingClientRect();
    await touchStart(rect.left + rect.width / 2, rect.top + rect.height / 2);
    await pause(40);
    await touchEnd();
    for (let i = 0; i < 100 && editing(grid); i++) await pause(10);
    await grid.whenIdle();
    expect(data.map((row) => row.country)).to.deep.equal(['Norway', 'Austria', 'Sweden']);
    expect(editing(grid)).to.equal(false);
  });
});

// ---------------------------------------------------------------- the chrome cells

describe('ae-grid evaluation fixes: the cells of the advanced filter bar and the side bar', () => {
  it('have no label of their own; the bar and the tab list inside carry the names', async () => {
    const grid = await mount(
      {
        columns: peopleColumns,
        data: people(30),
        rowId: 'id',
        advancedFilterBar: true,
        sideBar: { open: 'columns' },
      },
      { width: 1100, height: 420 },
    );
    const barCell = root(grid).querySelector('.chrome-bar') as HTMLElement;
    const sideCell = root(grid).querySelector('.chrome-side') as HTMLElement;
    // A label on a cell stands in for everything the cell shows. These cells have none: their
    // names are computed from what is in them.
    for (const cell of [barCell, sideCell]) {
      expect((await accessibleNode(cell)).role).to.equal('gridcell');
      expect(cell.hasAttribute('aria-label')).to.equal(false);
      expect(cell.hasAttribute('aria-labelledby')).to.equal(false);
    }
    // What the cells were labelled as names the group and the tab list inside them.
    const bar = await accessibleNode(
      root(grid).querySelector('[part="advanced-filter-bar"]') as HTMLElement,
    );
    expect([bar.role, bar.name]).to.deep.equal(['group', 'Advanced filter']);
    const tabs = await accessibleNode(root(grid).querySelector('[role="tablist"]') as HTMLElement);
    expect([tabs.role, tabs.name]).to.deep.equal(['tablist', 'Tool panels']);
    // Every control that shows text is named with that text.
    const controls = [
      ...barCell.querySelectorAll<HTMLElement>('button'),
      ...sideCell.querySelectorAll<HTMLElement>('[role="tab"], button'),
      // A control that is not rendered shows nothing (the button that folds column groups, while
      // there are none); `innerText` still reads its text.
    ].filter((control) => control.getClientRects().length > 0 && control.innerText.trim() !== '');
    expect(controls.length).to.be.greaterThan(3);
    for (const control of controls) {
      expect((await accessibleNode(control)).name).to.contain(control.innerText.trim());
    }
    await scanEverywhere(grid, 'bar and Columns panel');
    // The Filters panel, and the side bar closed to its tabs.
    grid.sideBar = { open: 'filters' };
    await grid.whenIdle();
    await scanEverywhere(grid, 'bar and Filters panel');
    grid.sideBar = true;
    await grid.whenIdle();
    await scanEverywhere(grid, 'bar and tabs');
    // The label follows the language.
    grid.messages = { advBarLabel: 'Erweiterter Filter', advNone: 'Kein erweiterter Filter' };
    await grid.whenIdle();
    const translated = await accessibleNode(
      root(grid).querySelector('[part="advanced-filter-bar"]') as HTMLElement,
    );
    expect(translated.name).to.equal('Erweiterter Filter');
    expect(
      (root(grid).querySelector('.chrome-bar') as HTMLElement).hasAttribute('aria-label'),
    ).to.equal(false);
  });
});

// ---------------------------------------------------------------- error text

describe('ae-grid evaluation fixes: error text', () => {
  it('reaches 4.5:1 in light and dark, with theme colors and without', async () => {
    const columns: AeGridColumn[] = [
      { id: 'id', header: 'ID', width: 70 },
      { id: 'name', header: 'Name', width: 120 },
      {
        id: 'amount',
        header: 'Amount',
        type: 'number',
        width: 110,
        editable: true,
        editor: { min: 0 },
      },
      { id: 'broken', header: 'Broken', width: 110, formula: '[amount] / [nope]' },
      { id: 'zero', header: 'Zero', width: 110, type: 'number', formula: '[amount] / 0' },
    ];
    const grid = await mount(
      {
        columns,
        data: people(30),
        rowId: 'id',
        editMode: 'apply',
        advancedFilterBar: true,
        selectionMode: 'multiple',
        selectedRowIds: ['p1'],
      },
      { width: 900, height: 420 },
    );
    // An expression the bar cannot read.
    const field = root(grid).querySelector('[part~="advanced-filter-input"]') as HTMLInputElement;
    field.focus();
    field.value = '[Amount] top 3';
    field.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    press(grid, 'Enter');
    await grid.whenIdle();
    const barError = root(grid).querySelector('.adv-bar-error') as HTMLElement;
    expect(barError.textContent).to.contain('at character');
    // A calculated column that cannot be computed, in a plain row and in a selected one.
    const plain = grid.getCellElement(0, 'broken') as HTMLElement;
    const selected = grid.getCellElement(1, 'broken') as HTMLElement;
    expect(plain.hasAttribute('data-formula-error')).to.equal(true);
    expect((selected.parentElement as HTMLElement).getAttribute('aria-selected')).to.equal('true');
    const divided = grid.getCellElement(0, 'zero') as HTMLElement;
    expect(divided.textContent).to.equal('#DIV/0!');
    const measure = async (what: string, texts: Record<string, HTMLElement>) => {
      try {
        // The colors first, from what is computed; then what the scan makes of the state.
        for (const scanning of [false, true]) {
          for (const scheme of ['light', 'dark'] as const) {
            for (const themed of [false, true]) {
              await useScheme(grid, scheme, themed);
              const where = `${scheme}${themed ? ', themed' : ''}`;
              if (scanning) {
                expect(await scan(grid), `${what}, ${where}`).to.deep.equal([]);
                continue;
              }
              for (const [name, element] of Object.entries(texts)) {
                expect(element.getBoundingClientRect().width, name).to.be.greaterThan(0);
                expect(contrast(element), `${name}, ${where}`).to.be.at.least(4.5);
              }
            }
          }
        }
        await useScheme(grid, 'forced');
        expect(await scan(grid), `${what}, forced`).to.deep.equal([]);
      } finally {
        await resetScheme(grid);
      }
    };
    await measure('bar error and formula errors', {
      'bar error': barError,
      'formula error': plain,
      'division by zero': divided,
      'formula error in a selected row': selected,
    });

    // The builder with a condition that is not finished.
    grid.openAdvancedFilter();
    await grid.whenIdle();
    const popup = root(grid).querySelector('[part~="advanced-filter-popup"]') as HTMLElement;
    const apply = [...popup.querySelectorAll('button')].find(
      (button) => button.textContent === 'Apply',
    ) as HTMLButtonElement;
    apply.click();
    const builderError = popup.querySelector('.adv-error') as HTMLElement;
    expect(builderError.textContent).to.not.equal('');
    await measure('builder error', { 'builder error': builderError });
    grid.closeAdvancedFilter();

    // An editor that refuses its value: the message under it.
    grid.startEditing(2, 'amount');
    const control = root(grid).querySelector('[part="editor-input"]') as HTMLInputElement;
    control.value = '-5';
    control.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    press(grid, 'Enter');
    const message = root(grid).querySelector('[part="editor-message"]') as HTMLElement;
    expect(message.textContent).to.not.equal('');
    await measure('invalid editor', { 'editor message': message });
    press(grid, 'Escape');

    // Rows the server could not deliver: the message in their place.
    grid.addEventListener('ae-grid-rows-request', (event) => {
      const { requestId } = (event as CustomEvent<{ requestId: number }>).detail;
      queueMicrotask(() => grid.failRows(requestId, 'The server said no'));
    });
    grid.advancedFilterBar = false;
    grid.remote = { rowCount: 200, debounce: 0 };
    for (let i = 0; i < 100 && !root(grid).querySelector('.remote-error-text'); i++) await wait(10);
    const failed = root(grid).querySelector('.remote-error-text') as HTMLElement;
    expect(failed.textContent).to.contain('The server said no');
    await measure('row that failed to load', { 'row error': failed });
  });
});

// ---------------------------------------------------------------- the rating

describe('ae-grid evaluation fixes: the name of a rating', () => {
  it('is the stars that are drawn: rounded and held to the scale', async () => {
    const data = [
      { id: 'a', score: 1.427804029735541 },
      { id: 'b', score: 44 },
      { id: 'c', score: -3 },
      { id: 'd', score: 2.5 },
      { id: 'e', score: '4' },
      { id: 'f', score: 3 },
    ];
    const grid = await mount({
      columns: [
        { id: 'id', header: 'ID', width: 60 },
        {
          id: 'score',
          header: 'Score',
          type: 'number',
          width: 140,
          cell: { kind: 'rating', max: 5 },
        },
      ] as AeGridColumn[],
      data,
      rowId: 'id',
    });
    const seen: Array<[string, string, string]> = [];
    for (let row = 0; row < data.length; row++) {
      const widget = (grid.getCellElement(row, 'score') as HTMLElement).querySelector(
        '[part="cell-rating"]',
      ) as HTMLElement;
      const node = await accessibleNode(widget);
      seen.push([widget.textContent ?? '', node.role, node.name]);
    }
    expect(seen).to.deep.equal([
      ['★☆☆☆☆', 'image', '1 of 5'],
      ['★★★★★', 'image', '5 of 5'],
      ['☆☆☆☆☆', 'image', '0 of 5'],
      ['★★★☆☆', 'image', '3 of 5'],
      ['★★★★☆', 'image', '4 of 5'],
      ['★★★☆☆', 'image', '3 of 5'],
    ]);
    // Find reads the same text: the row of 44 is found as "5 of 5", not as "44 of 5".
    const count = async (query: string) => {
      const done = new Promise<AeGridFindEventDetail>((resolve) => {
        const listener = (event: Event) => {
          const detail = (event as CustomEvent<AeGridFindEventDetail>).detail;
          if (detail.searching) return;
          grid.removeEventListener('ae-grid-find', listener);
          resolve(detail);
        };
        grid.addEventListener('ae-grid-find', listener);
      });
      grid.find = { query };
      return (await done).matchCount;
    };
    expect(await count('5 of 5')).to.equal(1);
    expect(await count('44 of')).to.equal(0);
    expect(await count('0 of 5')).to.equal(1);
    grid.find = null;
    await grid.whenIdle();
    // The words follow `messages`.
    grid.messages = { cellRating: '{value} von {max}' };
    await grid.whenIdle();
    const first = (grid.getCellElement(1, 'score') as HTMLElement).querySelector(
      '[part="cell-rating"]',
    ) as HTMLElement;
    expect((await accessibleNode(first)).name).to.equal('5 von 5');
    await scanEverywhere(grid, 'ratings');
  });
});

// ---------------------------------------------------------------- header tooltips

describe('ae-grid evaluation fixes: the tooltip of a header', () => {
  const LONG_GROUP = 'Everything that is known about the person';
  const LONG_COLUMN = 'The amount in the currency of the account';
  const tooltip = (grid: AeGrid) => root(grid).querySelector<HTMLElement>('[role="tooltip"]');

  async function mountHeaders(): Promise<AeGrid> {
    return mount({
      columns: peopleColumns.map((column) =>
        column.id === 'amount' ? { ...column, header: LONG_COLUMN, width: 90 } : column,
      ),
      data: people(30),
      rowId: 'id',
      columnGroups: [
        { id: 'who', header: LONG_GROUP, children: ['id'] },
        { id: 'rest', header: 'Rest', children: ['name', 'amount'] },
      ],
    });
  }

  it('is the description of a group header, and not part of its name', async () => {
    const grid = await mountHeaders();
    const cell = root(grid).querySelector(
      '[part="header-group-cell"][data-group-id="who"]',
    ) as HTMLElement;
    expect((await accessibleNode(cell)).name).to.equal(LONG_GROUP);
    cell.focus();
    await wait(650);
    const tip = tooltip(grid) as HTMLElement;
    expect(tip.textContent).to.equal(LONG_GROUP);
    expect(tip.getBoundingClientRect().width).to.be.greaterThan(0);
    // The header refers to the tooltip, and the browser has it as the header's description.
    expect(cell.getAttribute('aria-describedby')).to.equal(tip.id);
    const shown = await accessibleNode(cell);
    expect(shown.role).to.equal('columnheader');
    expect(shown.description).to.equal(LONG_GROUP);
    // The name is the header's text, once: the tooltip inside the cell is not read into it.
    expect(shown.name).to.equal(LONG_GROUP);
    expect((await accessibleNode(tip)).role).to.equal('tooltip');
    await scanEverywhere(grid, 'group header with its tooltip');
    // The scan changed the color scheme, which leaves the tooltip alone.
    expect(tooltip(grid) === tip).to.equal(true);
    press(grid, 'Escape');
    expect(tooltip(grid)).to.equal(null);
    expect(cell.hasAttribute('aria-describedby')).to.equal(false);
    expect((await accessibleNode(cell)).description).to.equal('');
  });

  it('is one of the descriptions of a column header, beside its filter', async () => {
    const grid = await mountHeaders();
    grid.filters = { amount: { kind: 'number', op: 'gt', value: 5 } };
    await grid.whenIdle();
    const cell = grid.getCellElement(-1, 'amount') as HTMLElement;
    const filterId = cell.getAttribute('aria-describedby') as string;
    const filterText = root(grid).getElementById(filterId)?.textContent ?? '';
    expect(filterText).to.contain('5');
    expect((await accessibleNode(cell)).description).to.equal(filterText);
    grid.focusCell(-1, 'amount');
    await wait(650);
    const tip = tooltip(grid) as HTMLElement;
    expect(tip.textContent).to.equal(LONG_COLUMN);
    expect(cell.getAttribute('aria-describedby')).to.equal(`${filterId} ${tip.id}`);
    const shown = await accessibleNode(cell);
    expect(shown.name).to.equal(LONG_COLUMN);
    expect(shown.description).to.equal(`${filterText} ${LONG_COLUMN}`);
    await scanEverywhere(grid, 'column header with its tooltip');
    press(grid, 'Escape');
    expect(tooltip(grid)).to.equal(null);
    // The filter's description stays, and goes with the filter.
    expect(cell.getAttribute('aria-describedby')).to.equal(filterId);
    grid.filters = {};
    await grid.whenIdle();
    expect(cell.hasAttribute('aria-describedby')).to.equal(false);
  });
});

// ---------------------------------------------------------------- the order of header cells

describe('ae-grid evaluation fixes: header cells in the document', () => {
  /** Column ids of the header cells as they stand in the document, not sorted by anything. */
  const inDocument = (grid: AeGrid) =>
    [...root(grid).querySelectorAll<HTMLElement>('.header-row > [role="columnheader"]')].map(
      (cell) => cell.getAttribute('data-column-id'),
    );
  /** The same by where the cells are on screen, from the inline start. */
  const onScreen = (grid: AeGrid) =>
    [...root(grid).querySelectorAll<HTMLElement>('.header-row > [role="columnheader"]')]
      .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)
      .map((cell) => cell.getAttribute('data-column-id'));
  const groupsInDocument = (grid: AeGrid) =>
    [...root(grid).querySelectorAll<HTMLElement>('[part="header-group-cell"]')].map(
      (cell) => `${cell.getAttribute('data-group-id')}@${cell.getAttribute('aria-colindex')}`,
    );

  it('stand in the order they are shown in after a column is hidden and shown again', async () => {
    const grid = await mount({ columns: peopleColumns, data: people(30), rowId: 'id' });
    const all = ['id', 'name', 'amount', 'joined', 'active', 'city'];
    expect(inDocument(grid)).to.deep.equal(all);
    grid.setColumnVisible('name', false);
    await grid.whenIdle();
    expect(inDocument(grid)).to.deep.equal(['id', 'amount', 'joined', 'active', 'city']);
    grid.setColumnVisible('name', true);
    await grid.whenIdle();
    expect(onScreen(grid)).to.deep.equal(all);
    expect(inDocument(grid)).to.deep.equal(all);
    // Several at once, through the view.
    grid.view = { ...grid.getView(), hidden: ['id', 'joined', 'city'] };
    await grid.whenIdle();
    grid.view = { ...grid.getView(), hidden: [] };
    await grid.whenIdle();
    expect(inDocument(grid)).to.deep.equal(all);
    // Moved, and pinned to either side.
    grid.moveColumn('city', 0);
    await grid.whenIdle();
    expect(onScreen(grid)).to.deep.equal(['city', 'id', 'name', 'amount', 'joined', 'active']);
    expect(inDocument(grid)).to.deep.equal(onScreen(grid));
    grid.setColumnPin('joined', 'left');
    grid.setColumnPin('id', 'right');
    await grid.whenIdle();
    expect(onScreen(grid)).to.deep.equal(['joined', 'city', 'name', 'amount', 'active', 'id']);
    expect(inDocument(grid)).to.deep.equal(onScreen(grid));
    await scanEverywhere(grid, 'columns moved and pinned');
  });

  it('stand in order after columns scroll out and back in', async () => {
    const columns: AeGridColumn[] = [];
    for (let i = 0; i < 40; i++) columns.push({ id: `c${i}`, header: `C${i}`, width: 120 });
    const row: Record<string, number> = {};
    for (let i = 0; i < 40; i++) row[`c${i}`] = i;
    const grid = await mount({ columns, data: [row, row, row] });
    const first = inDocument(grid);
    expect(first[0]).to.equal('c0');
    const view = viewport(grid);
    for (const left of [1800, 3600, 900, 0, 2400, 300]) {
      view.scrollLeft = left;
      view.dispatchEvent(new Event('scroll'));
      await grid.whenIdle();
      const now = inDocument(grid);
      const numbers = now.map((id) => Number((id as string).slice(1)));
      expect(numbers.length).to.be.greaterThan(5);
      expect(numbers, `at ${left}`).to.deep.equal([...numbers].sort((a, b) => a - b));
    }
  });

  it('keep the focus and an open popup while their neighbours are put in order', async () => {
    const grid = await mount({
      columns: peopleColumns,
      data: people(30),
      rowId: 'id',
      columnGroups: [
        { id: 'who', header: 'Who', children: ['id', 'name'] },
        { id: 'what', header: 'What', children: ['amount', 'joined'] },
        { id: 'where', header: 'Where', children: ['active', 'city'] },
      ],
    });
    // A header moved with the keyboard keeps the focus: the others move around it.
    grid.focusCell(-1, 'name');
    const moved = grid.getCellElement(-1, 'name') as HTMLElement;
    let blurs = 0;
    moved.addEventListener('blur', () => blurs++);
    press(grid, 'ArrowRight', { ctrlKey: true, shiftKey: true });
    await grid.whenIdle();
    press(grid, 'ArrowRight', { ctrlKey: true, shiftKey: true });
    await grid.whenIdle();
    expect(onScreen(grid)).to.deep.equal(['id', 'amount', 'joined', 'name', 'active', 'city']);
    expect(inDocument(grid)).to.deep.equal(onScreen(grid));
    expect(grid.getCellElement(-1, 'name') === moved).to.equal(true);
    expect(root(grid).activeElement === moved).to.equal(true);
    expect(blurs).to.equal(0);
    // The group cells above follow: "Who" is split around the columns of "What".
    expect(groupsInDocument(grid)).to.deep.equal(['who@1', 'what@2', 'who@4', 'where@5']);
    press(grid, 'ArrowLeft', { ctrlKey: true, shiftKey: true });
    await grid.whenIdle();
    press(grid, 'ArrowLeft', { ctrlKey: true, shiftKey: true });
    await grid.whenIdle();
    expect(inDocument(grid)).to.deep.equal(['id', 'name', 'amount', 'joined', 'active', 'city']);
    expect(groupsInDocument(grid)).to.deep.equal(['who@1', 'what@3', 'where@5']);
    expect(root(grid).activeElement === moved).to.equal(true);
    expect(blurs).to.equal(0);

    // The column chooser is a popup inside a header cell. Columns hidden and shown from it
    // come back in place, and the chooser stays open with the focus in it.
    grid.openColumnChooser();
    await grid.whenIdle();
    const chooser = root(grid).querySelector('[part~="popup"]') as HTMLElement;
    const owner = chooser.closest('[role="columnheader"]') as HTMLElement;
    expect(owner.getAttribute('data-column-id')).to.equal('name');
    grid.setColumnVisible('id', false);
    grid.setColumnVisible('amount', false);
    await grid.whenIdle();
    grid.setColumnVisible('amount', true);
    grid.setColumnVisible('id', true);
    grid.moveColumn('city', 0);
    await grid.whenIdle();
    expect(onScreen(grid)).to.deep.equal(['city', 'id', 'name', 'amount', 'joined', 'active']);
    expect(inDocument(grid)).to.deep.equal(onScreen(grid));
    expect(chooser.isConnected).to.equal(true);
    expect(chooser.matches(':popover-open')).to.equal(true);
    expect(chooser.closest('[role="columnheader"]') === owner).to.equal(true);
    expect(chooser.contains(root(grid).activeElement)).to.equal(true);
    await scanEverywhere(grid, 'chooser open, columns moved');
  });
});
