import { expect } from '@open-wc/testing';
import type {
  AeGrid,
  AeGridCellEditEventDetail,
  AeGridColumn,
  AeGridEditorOptionsRequestEventDetail,
} from '../src/index';
import { cell, columnar, mount, nextEvent, press, root, scrollTo } from './helpers';

type Row = {
  id: string;
  name: string;
  country: string;
  city: string | null;
  tags: string[] | null;
  due: string | null;
  at: string | null;
  start: string;
  share: number;
  price: number;
  qty: number;
  done: boolean;
  locked: boolean;
};

const CITIES: Record<string, string[]> = {
  NO: ['Oslo', 'Bergen', 'Tromsø'],
  SE: ['Stockholm', 'Malmö'],
};

function makeRows(count: number): Row[] {
  const out: Row[] = [];
  for (let i = 0; i < count; i++) {
    out.push({
      id: `r${i}`,
      name: `Name ${i}`,
      country: i % 2 ? 'SE' : 'NO',
      city: i % 2 ? 'Stockholm' : 'Oslo',
      tags: i === 0 ? ['red', 'blue'] : null,
      due: '2024-03-15',
      at: '2024-03-05T14:30:00.000Z',
      start: '09:30',
      share: 0.5,
      price: 10,
      qty: 5,
      done: i % 2 === 0,
      locked: i === 3,
    });
  }
  return out;
}

const COUNTRY_OPTIONS = [
  { value: 'NO', label: 'Norway', description: 'Kingdom', group: 'Nordic', tone: 'positive' },
  { value: 'SE', label: 'Sweden', description: 'Kingdom', group: 'Nordic' },
  { value: 'DK', label: 'Denmark', group: 'Nordic' },
  { value: 'DE', label: 'Germany', group: 'Central', tone: 'warning' },
  { value: 'CH', label: 'Switzerland', group: 'Central' },
  { value: 'SZ', label: 'Eswatini' },
];

const TAGS = ['red', 'green', 'blue', 'black', 'white'];

function columnsFor(overrides: Record<string, Partial<AeGridColumn>> = {}): AeGridColumn[] {
  const base: AeGridColumn[] = [
    { id: 'id', header: 'ID', width: 60 },
    {
      id: 'country',
      header: 'Country',
      width: 120,
      editable: true,
      editor: { kind: 'richSelect', options: COUNTRY_OPTIONS as never },
    },
    {
      id: 'city',
      header: 'City',
      width: 120,
      editable: true,
      editor: { kind: 'richSelect', optionsFrom: { field: 'country', map: CITIES } },
    },
    {
      id: 'tags',
      header: 'Tags',
      width: 160,
      editable: true,
      editor: { kind: 'richSelect', multiple: true, options: TAGS },
    },
    { id: 'due', header: 'Due', type: 'date', width: 130, editable: true },
    {
      id: 'at',
      header: 'At',
      type: 'date',
      width: 190,
      editable: true,
      editor: { kind: 'datetime' },
    },
    {
      id: 'start',
      header: 'Start',
      width: 100,
      editable: true,
      editor: { kind: 'time', min: '08:00', max: '18:00' },
    },
    {
      id: 'share',
      header: 'Share',
      type: 'number',
      width: 90,
      editable: true,
      format: { kind: 'percent', maximumFractionDigits: 1 },
    },
    {
      id: 'price',
      header: 'Price',
      type: 'number',
      width: 100,
      editable: true,
      format: { kind: 'currency', currency: 'EUR' },
    },
    {
      id: 'qty',
      header: 'Qty',
      type: 'number',
      width: 90,
      editable: true,
      editor: { spinner: true, min: 0, max: 20, step: 2 },
    },
    {
      id: 'done',
      header: 'Done',
      type: 'boolean',
      width: 80,
      editable: true,
      editor: { kind: 'checkbox' },
    },
  ];
  return base.map((column) => ({ ...column, ...overrides[column.id] }));
}

const live = () => document.querySelector('[data-ae-grid-announcer]') as HTMLElement;
const input = (grid: AeGrid) =>
  root(grid).querySelector('[part="editor"] [part="editor-input"]') as HTMLInputElement;
const editorOpen = (grid: AeGrid) => root(grid).querySelector('[part="editor"]') !== null;
const listbox = (grid: AeGrid) => root(grid).querySelector('[role="listbox"]') as HTMLElement;
const options = (grid: AeGrid) =>
  [...root(grid).querySelectorAll<HTMLElement>('[role="option"]')].sort(
    (a, b) => Number(a.getAttribute('aria-posinset')) - Number(b.getAttribute('aria-posinset')),
  );
const labels = (grid: AeGrid) =>
  options(grid).map((option) => option.querySelector('.editor-option-label')?.textContent);
const expanded = (grid: AeGrid) => input(grid).getAttribute('aria-expanded');
const activeOption = (grid: AeGrid) => {
  const id = input(grid).getAttribute('aria-activedescendant');
  return id ? (root(grid).getElementById(id) as HTMLElement | null) : null;
};
const activeLabel = (grid: AeGrid) =>
  activeOption(grid)?.querySelector('.editor-option-label')?.textContent ?? null;
const dialog = (grid: AeGrid) => root(grid).querySelector('[role="dialog"]') as HTMLElement | null;
const dialogOpen = (grid: AeGrid) => {
  const el = dialog(grid);
  return el !== null && !el.hidden && el.getBoundingClientRect().width > 0;
};
const focusedDay = (grid: AeGrid) => {
  const el = root(grid).activeElement as HTMLElement | null;
  const day = el && el.tagName === 'TD' ? Number(el.getAttribute('data-day')) : NaN;
  return day === day ? new Date(day).toISOString().slice(0, 10) : null;
};
const message = (grid: AeGrid) =>
  (root(grid).querySelector('[part="editor-message"]') as HTMLElement | null)?.textContent ?? '';

function type(grid: AeGrid, text: string): void {
  const control = input(grid);
  control.value = text;
  control.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
}

function edits(grid: AeGrid): AeGridCellEditEventDetail[] {
  const seen: AeGridCellEditEventDetail[] = [];
  grid.addEventListener('ae-grid-cell-edit', (event) =>
    seen.push((event as CustomEvent<AeGridCellEditEventDetail>).detail),
  );
  return seen;
}

async function mountRows(
  count = 12,
  props: Record<string, unknown> = {},
  overrides: Record<string, Partial<AeGridColumn>> = {},
) {
  const data = makeRows(count);
  const grid = await mount(
    { columns: columnsFor(overrides), data, rowId: 'id', editMode: 'apply', ...props },
    { width: 1300, height: 420 },
  );
  return { grid, data };
}

const isoDay = (epoch: number) => new Date(epoch).toISOString().slice(0, 10);
const DAY = 86_400_000;

describe('ae-grid richer editors', () => {
  describe('richSelect', () => {
    it('is a combobox with a listbox popup; ArrowDown walks, Enter chooses and commits', async () => {
      const { grid, data } = await mountRows();
      const seen = edits(grid);
      expect(grid.startEditing(0, 'country')).to.equal(true);
      const control = input(grid);
      expect(control.getAttribute('role')).to.equal('combobox');
      expect(control.getAttribute('aria-autocomplete')).to.equal('list');
      expect(control.getAttribute('aria-haspopup')).to.equal('listbox');
      expect(expanded(grid)).to.equal('false');
      // The field shows the label of the stored value.
      expect(control.value).to.equal('Norway');
      expect(root(grid).activeElement === control).to.equal(true);

      press(grid, 'ArrowDown');
      expect(expanded(grid)).to.equal('true');
      const list = listbox(grid);
      expect(list.id).to.equal(control.getAttribute('aria-controls'));
      expect(list.getBoundingClientRect().height).to.be.greaterThan(0);
      expect(labels(grid)).to.deep.equal(COUNTRY_OPTIONS.map((option) => option.label));
      expect(options(grid).map((option) => option.getAttribute('aria-setsize'))).to.deep.equal(
        COUNTRY_OPTIONS.map(() => String(COUNTRY_OPTIONS.length)),
      );
      // The current value is the active, selected option.
      expect(activeLabel(grid)).to.equal('Norway');
      expect(activeOption(grid)?.getAttribute('aria-selected')).to.equal('true');

      press(grid, 'ArrowDown');
      expect(activeLabel(grid)).to.equal('Sweden');
      press(grid, 'ArrowDown');
      press(grid, 'ArrowDown');
      expect(activeLabel(grid)).to.equal('Germany');
      press(grid, 'ArrowUp');
      expect(activeLabel(grid)).to.equal('Denmark');
      // Focus never leaves the field.
      expect(root(grid).activeElement === control).to.equal(true);

      press(grid, 'Enter');
      expect(editorOpen(grid)).to.equal(false);
      expect(data[0].country).to.equal('DK');
      expect(seen.length).to.equal(1);
      expect(seen[0].oldValue).to.equal('NO');
      expect(seen[0].newValue).to.equal('DK');
      expect(seen[0].columnId).to.equal('country');
      // Enter moves down, as for any editor.
      expect(grid.activeCell?.rowIndex).to.equal(1);
      expect(root(grid).querySelector('[part~="editor-popup"]')).to.equal(null);
    });

    it('filters as the user types and takes the first match with Enter', async () => {
      const { grid, data } = await mountRows();
      grid.focusCell(1, 'country');
      // A printable key opens the editor with that text and the filtered list.
      press(grid, 's');
      await Promise.resolve();
      expect(input(grid).value).to.equal('s');
      expect(expanded(grid)).to.equal('true');
      const withS = COUNTRY_OPTIONS.filter((o) => o.label.toLowerCase().includes('s')).map(
        (o) => o.label,
      );
      expect(labels(grid)).to.deep.equal(withS);
      type(grid, 'sw');
      const withSw = COUNTRY_OPTIONS.filter((o) => o.label.toLowerCase().includes('sw')).map(
        (o) => o.label,
      );
      expect(withSw.length).to.equal(3);
      expect(labels(grid)).to.deep.equal(withSw);
      expect(activeLabel(grid)).to.equal(withSw[0]);
      // An exact label wins over an earlier partial match.
      type(grid, 'eswatini');
      expect(activeLabel(grid)).to.equal('Eswatini');
      type(grid, 'SWITZ');
      expect(labels(grid)).to.deep.equal(['Switzerland']);
      press(grid, 'Enter');
      expect(data[1].country).to.equal('CH');
    });

    it('refuses text that is no choice, and Escape closes the list before the editor', async () => {
      const { grid, data } = await mountRows();
      grid.startEditing(0, 'country');
      type(grid, 'zzz');
      expect(options(grid).length).to.equal(0);
      const status = root(grid).querySelector('[part="editor-list-status"]') as HTMLElement;
      expect(status.textContent).to.equal('No matches');
      expect(live().textContent).to.equal('No matches');
      press(grid, 'Enter');
      expect(editorOpen(grid)).to.equal(true);
      expect(message(grid)).to.not.equal('');
      expect(input(grid).getAttribute('aria-invalid')).to.equal('true');
      expect(data[0].country).to.equal('NO');
      // First Escape: the list. Second: the editor, without a change.
      expect(expanded(grid)).to.equal('true');
      press(grid, 'Escape');
      expect(expanded(grid)).to.equal('false');
      expect(editorOpen(grid)).to.equal(true);
      press(grid, 'Escape');
      expect(editorOpen(grid)).to.equal(false);
      expect(data[0].country).to.equal('NO');
      expect(grid.activeCell?.columnId).to.equal('country');
    });

    it('stores typed text with allowCustom, and null when emptied', async () => {
      const { grid, data } = await mountRows(
        12,
        {},
        {
          country: {
            editor: { kind: 'richSelect', allowCustom: true, options: COUNTRY_OPTIONS as never },
          },
        },
      );
      grid.startEditing(0, 'country');
      type(grid, 'Atlantis');
      press(grid, 'Enter');
      expect(data[0].country).to.equal('Atlantis');
      // A label still stores the option's value.
      grid.startEditing(1, 'country');
      type(grid, 'germany');
      press(grid, 'Enter');
      expect(data[1].country).to.equal('DE');
      grid.startEditing(2, 'country');
      type(grid, '');
      press(grid, 'Enter');
      expect(data[2].country).to.equal(null);
    });

    it('shows groups, descriptions and tones, and counts options without the headings', async () => {
      const { grid } = await mountRows();
      grid.startEditing(0, 'country');
      press(grid, 'ArrowDown');
      const headings = [...root(grid).querySelectorAll('[part="editor-option-group"]')];
      expect(headings.map((el) => el.textContent).sort()).to.deep.equal(['Central', 'Nordic']);
      expect(headings.every((el) => el.getAttribute('role') === 'presentation')).to.equal(true);
      const all = options(grid);
      expect(all.map((el) => el.getAttribute('aria-posinset'))).to.deep.equal(
        COUNTRY_OPTIONS.map((_, index) => String(index + 1)),
      );
      // An option is named by the texts it shows; the heading it stands under describes it.
      expect(all.some((el) => el.hasAttribute('aria-label'))).to.equal(false);
      expect(all[0].textContent).to.equal('Norway Kingdom');
      expect(all[0].getAttribute('aria-description')).to.equal('Nordic');
      expect(all[0].getAttribute('data-tone')).to.equal('positive');
      expect(all[3].getAttribute('data-tone')).to.equal('warning');
      expect(all[5].hasAttribute('aria-description')).to.equal(false);
      // ArrowUp from the first option does not land on its heading.
      press(grid, 'ArrowUp');
      expect(activeLabel(grid)).to.equal('Norway');
      await expect(grid).to.be.accessible();
    });

    it('chooses with a click and keeps the focus in the field while the list is pressed', async () => {
      const { grid, data } = await mountRows();
      grid.startEditing(0, 'country');
      press(grid, 'ArrowDown');
      const target = options(grid)[3];
      const down = new MouseEvent('mousedown', { bubbles: true, composed: true, cancelable: true });
      expect(target.dispatchEvent(down)).to.equal(false);
      target.click();
      expect(data[0].country).to.equal('DE');
      expect(editorOpen(grid)).to.equal(false);
      expect(grid.activeCell?.rowIndex).to.equal(0);
    });

    it('holds 100,000 options with a bounded list', async function () {
      this.timeout(60000);
      const many: Array<{ value: number; label: string }> = [];
      for (let i = 0; i < 100_000; i++) many.push({ value: i, label: `Item ${i}` });
      const { grid, data } = await mountRows(
        12,
        {},
        { qty: { editor: { kind: 'richSelect', options: many } } },
      );
      // A pass over so many choices may take more than one stretch on a busy machine: the
      // list says so with `aria-busy` until it holds the result.
      const settled = async () => {
        for (let i = 0; i < 400 && listbox(grid).hasAttribute('aria-busy'); i++) {
          await new Promise((resolve) => setTimeout(resolve, 5));
        }
        expect(listbox(grid).hasAttribute('aria-busy')).to.equal(false);
      };
      grid.startEditing(0, 'qty');
      expect(input(grid).value).to.equal('Item 5');
      press(grid, 'ArrowDown');
      await settled();
      expect(options(grid).length).to.be.lessThan(16);
      expect(options(grid)[0].getAttribute('aria-setsize')).to.equal('100000');
      expect(activeLabel(grid)).to.equal('Item 5');
      for (let i = 0; i < 5; i++) press(grid, 'PageDown');
      expect(activeLabel(grid)).to.equal('Item 45');
      expect(options(grid).length).to.be.lessThan(16);
      // The far end of the list.
      const list = listbox(grid);
      list.scrollTop = list.scrollHeight;
      list.dispatchEvent(new Event('scroll'));
      const shown = labels(grid);
      expect(shown[shown.length - 1]).to.equal('Item 99999');
      expect(root(grid).querySelectorAll('[part~="editor-popup"] *').length).to.be.lessThan(60);
      // Filtering 100,000 labels.
      type(grid, 'item 9999');
      await settled();
      const expected = many.filter((o) => o.label.toLowerCase().includes('item 9999')).length;
      expect(expected).to.equal(11);
      expect(options(grid)[0].getAttribute('aria-setsize')).to.equal(String(expected));
      type(grid, 'Item 77777');
      await settled();
      expect(labels(grid)).to.deep.equal(['Item 77777']);
      press(grid, 'Enter');
      expect(data[0].qty).to.equal(77777);
    });

    it('places the list under the cell, at the inline start in right-to-left too', async () => {
      // Narrower than the test page, so that the page's edge does not move the list.
      const data = makeRows(12);
      const grid = await mount(
        { columns: columnsFor().slice(0, 4), data, rowId: 'id', editMode: 'apply' },
        { width: 700, height: 400 },
      );
      grid.startEditing(2, 'country');
      press(grid, 'ArrowDown');
      const popup = () =>
        (root(grid).querySelector('[part~="editor-popup"]') as HTMLElement).getBoundingClientRect();
      let box = cell(grid, 2, 2)!.getBoundingClientRect();
      expect(Math.abs(popup().left - box.left)).to.be.lessThan(2);
      expect(popup().top).to.be.at.least(box.bottom);
      expect(popup().top - box.bottom).to.be.lessThan(6);
      grid.stopEditing(true);

      grid.dir = 'rtl';
      await grid.whenIdle();
      grid.startEditing(2, 'country');
      press(grid, 'ArrowDown');
      box = cell(grid, 2, 2)!.getBoundingClientRect();
      expect(Math.abs(popup().right - box.right)).to.be.lessThan(2);
      expect(popup().left).to.be.at.least(0);
      expect(popup().top).to.be.at.least(box.bottom);
      expect(labels(grid)).to.deep.equal(COUNTRY_OPTIONS.map((option) => option.label));
      press(grid, 'ArrowDown');
      press(grid, 'Enter');
      expect(grid.activeCell?.columnId).to.equal('country');
      await expect(grid).to.be.accessible();
    });

    it('follows the cell when the grid scrolls and goes away with the editor', async () => {
      const { grid } = await mountRows(3000);
      grid.startEditing(3, 'country');
      press(grid, 'ArrowDown');
      const popup = root(grid).querySelector('[part~="editor-popup"]') as HTMLElement;
      const before = popup.getBoundingClientRect().top;
      await scrollTo(grid, 40);
      expect(Math.round(before - popup.getBoundingClientRect().top)).to.equal(40);
      // Far away and back: the list is still the open list of the same editor.
      await scrollTo(grid, 60000);
      await scrollTo(grid, 0);
      expect(expanded(grid)).to.equal('true');
      expect(popup.matches(':popover-open')).to.equal(true);
      expect(Math.round(popup.getBoundingClientRect().top)).to.equal(Math.round(before));
      expect(root(grid).activeElement === input(grid)).to.equal(true);
      press(grid, 'ArrowDown');
      press(grid, 'Enter');
      expect(grid.getRow(3)?.data).to.have.property('country', 'DK');
      expect(popup.isConnected).to.equal(false);
      // A scroll of the page moves it too.
      grid.startEditing(4, 'country');
      press(grid, 'ArrowDown');
      const next = root(grid).querySelector('[part~="editor-popup"]') as HTMLElement;
      const top = next.getBoundingClientRect().top;
      const spacer = document.createElement('div');
      spacer.style.height = '3000px';
      document.body.append(spacer);
      try {
        window.scrollTo(0, 30);
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        expect(Math.round(top - next.getBoundingClientRect().top)).to.equal(window.scrollY);
        expect(window.scrollY).to.be.greaterThan(0);
      } finally {
        window.scrollTo(0, 0);
        spacer.remove();
      }
      grid.stopEditing(true);
      expect(next.isConnected).to.equal(false);
    });

    describe('multiple', () => {
      it('stores an array, shows chips, toggles with Enter and removes with Backspace', async () => {
        const { grid, data } = await mountRows();
        const seen = edits(grid);
        expect(cell(grid, 0, 4)!.textContent).to.equal('red, blue');
        grid.startEditing(0, 'tags');
        const chips = () =>
          [...root(grid).querySelectorAll('[part="editor-chip"]')].map((el) => el.textContent);
        expect(chips()).to.deep.equal(['red', 'blue']);
        expect(input(grid).value).to.equal('');
        expect(input(grid).getAttribute('aria-describedby')).to.equal(
          root(grid).querySelector('[part="editor-chips"]')!.id,
        );
        press(grid, 'ArrowDown');
        expect(listbox(grid).getAttribute('aria-multiselectable')).to.equal('true');
        expect(
          options(grid)
            .filter((el) => el.getAttribute('aria-selected') === 'true')
            .map((el) => el.textContent),
        ).to.deep.equal(['red', 'blue']);
        // The list opened on its first choice (red). Enter toggles the active choice and
        // leaves the list open.
        expect(activeLabel(grid)).to.equal('red');
        press(grid, 'ArrowDown'); // green
        press(grid, 'Enter');
        expect(editorOpen(grid)).to.equal(true);
        expect(expanded(grid)).to.equal('true');
        expect(chips()).to.deep.equal(['red', 'blue', 'green']);
        expect(live().textContent).to.equal('green selected');
        press(grid, 'ArrowUp'); // red
        press(grid, 'Enter');
        expect(chips()).to.deep.equal(['blue', 'green']);
        expect(live().textContent).to.equal('red removed');
        // Typing filters; Enter takes the match and clears the text.
        type(grid, 'wh');
        expect(labels(grid)).to.deep.equal(['white']);
        press(grid, 'Enter');
        expect(chips()).to.deep.equal(['blue', 'green', 'white']);
        expect(input(grid).value).to.equal('');
        // Backspace in the empty field removes the last one.
        press(grid, 'Backspace');
        expect(chips()).to.deep.equal(['blue', 'green']);
        // Escape closes the list, Enter then commits.
        press(grid, 'Escape');
        expect(editorOpen(grid)).to.equal(true);
        press(grid, 'Enter');
        expect(editorOpen(grid)).to.equal(false);
        expect(data[0].tags).to.deep.equal(['blue', 'green']);
        expect(seen.length).to.equal(1);
        expect(seen[0].newValue).to.deep.equal(['blue', 'green']);
        expect(cell(grid, 0, 4)!.textContent).to.equal('blue, green');
      });

      it('changes nothing when the same values are left, and clears to null', async () => {
        const { grid, data } = await mountRows();
        const seen = edits(grid);
        const before = data[0].tags;
        grid.startEditing(0, 'tags');
        press(grid, 'ArrowDown');
        press(grid, 'Enter'); // red off
        press(grid, 'Enter'); // red on again, now last
        press(grid, 'Escape');
        press(grid, 'Enter');
        expect(seen.length).to.equal(1);
        expect(data[0].tags).to.deep.equal(['blue', 'red']);
        grid.startEditing(0, 'tags');
        press(grid, 'Backspace');
        press(grid, 'Backspace');
        press(grid, 'Enter');
        // An emptied cell that held an array holds an empty one; the old array is not touched.
        expect(data[0].tags).to.deep.equal([]);
        expect(before).to.deep.equal(['red', 'blue']);
        expect(cell(grid, 0, 4)!.textContent).to.equal('');
        // Nothing chosen, nothing changed: no event.
        grid.startEditing(1, 'tags');
        press(grid, 'Enter');
        expect(seen.length).to.equal(2);
        await expect(grid).to.be.accessible();
      });

      it('validates pasted lists against the choices and undoes as one step', async () => {
        const { grid, data } = await mountRows();
        grid.focusCell(1, 'tags');
        const detail = grid.paste('green, white\nred, purple');
        expect(detail?.applied).to.equal(1);
        expect(data[1].tags).to.deep.equal(['green', 'white']);
        expect(data[2].tags).to.equal(null);
        expect(detail?.rejected.length).to.equal(1);
        expect(detail?.rejected[0].reason).to.equal('invalid');
        grid.undo();
        expect(data[1].tags).to.equal(null);
      });

      it('is accessible with chips and the list open', async () => {
        const { grid } = await mountRows();
        grid.startEditing(0, 'tags');
        press(grid, 'ArrowDown');
        await expect(grid).to.be.accessible();
      });
    });

    describe('options from the page', () => {
      const asyncColumn = {
        country: { editor: { kind: 'richSelect' as const, asyncOptions: true } },
      };

      it('asks with ae-grid-editor-options-request and lists what provideEditorOptions gives', async () => {
        const { grid, data } = await mountRows(12, {}, asyncColumn);
        const requests: AeGridEditorOptionsRequestEventDetail[] = [];
        grid.addEventListener('ae-grid-editor-options-request', (event) =>
          requests.push((event as CustomEvent<AeGridEditorOptionsRequestEventDetail>).detail),
        );
        grid.startEditing(2, 'country');
        // The stored value is shown as it is: its label is not known yet.
        expect(input(grid).value).to.equal('NO');
        let asked = nextEvent<AeGridEditorOptionsRequestEventDetail>(
          grid,
          'ae-grid-editor-options-request',
        );
        press(grid, 'ArrowDown');
        const status = root(grid).querySelector('[part="editor-list-status"]') as HTMLElement;
        expect(status.textContent).to.equal('Loading…');
        const first = (await asked).detail;
        expect(first.columnId).to.equal('country');
        expect(first.rowId).to.equal('r2');
        expect(first.query).to.equal('');
        expect(typeof first.requestId).to.equal('string');
        expect(grid.provideEditorOptions('nope', COUNTRY_OPTIONS as never)).to.equal(false);
        expect(grid.provideEditorOptions(first.requestId, COUNTRY_OPTIONS as never)).to.equal(true);
        expect(labels(grid)).to.deep.equal(COUNTRY_OPTIONS.map((option) => option.label));
        expect(status.hidden).to.equal(true);
        expect(live().textContent).to.equal('6 options');

        // Typing asks again, once the typing pauses; the page filters.
        asked = nextEvent(grid, 'ae-grid-editor-options-request');
        type(grid, 'g');
        type(grid, 'ge');
        const second = (await asked).detail;
        expect(second.query).to.equal('ge');
        expect(requests.length).to.equal(2);
        // An answer to the earlier request is too late.
        expect(grid.provideEditorOptions(first.requestId, [])).to.equal(false);
        expect(
          grid.provideEditorOptions(second.requestId, [{ value: 'DE', label: 'Germany' }]),
        ).to.equal(true);
        expect(labels(grid)).to.deep.equal(['Germany']);
        expect(live().textContent).to.equal('1 option');
        press(grid, 'ArrowDown');
        press(grid, 'Enter');
        expect(data[2].country).to.equal('DE');
        // The editor is closed: nobody waits for an answer.
        expect(grid.provideEditorOptions(second.requestId, [])).to.equal(false);
      });

      it('ignores hostile answers', async () => {
        const { grid } = await mountRows(12, {}, asyncColumn);
        grid.startEditing(0, 'country');
        const asked = nextEvent<AeGridEditorOptionsRequestEventDetail>(
          grid,
          'ae-grid-editor-options-request',
        );
        press(grid, 'ArrowDown');
        const { requestId } = (await asked).detail;
        const hostile = [
          { value: { nested: true } },
          { value: () => 1 },
          { value: 'ok', label: '<img src=x onerror=alert(1)>' },
          'plain',
          'plain',
          null,
        ];
        expect(grid.provideEditorOptions(requestId, hostile as never)).to.equal(true);
        expect(labels(grid)).to.deep.equal(['<img src=x onerror=alert(1)>', 'plain', '']);
        expect(root(grid).querySelector('[part~="editor-popup"] img')).to.equal(null);
        expect(grid.provideEditorOptions(requestId, 'x' as never)).to.equal(true);
        expect(options(grid).length).to.equal(0);
        expect((grid.provideEditorOptions as (...args: unknown[]) => boolean)()).to.equal(false);
      });
    });

    describe('optionsFrom', () => {
      it('offers the choices that belong to another field of the row', async () => {
        const { grid, data } = await mountRows();
        grid.startEditing(0, 'city');
        press(grid, 'ArrowDown');
        expect(labels(grid)).to.deep.equal(CITIES.NO);
        press(grid, 'ArrowDown');
        press(grid, 'Enter');
        expect(data[0].city).to.equal('Bergen');
        grid.startEditing(1, 'city');
        press(grid, 'ArrowDown');
        expect(labels(grid)).to.deep.equal(CITIES.SE);
        press(grid, 'Escape');
        press(grid, 'Escape');
        // The other field changes: so do the choices.
        grid.applyEdits([{ rowId: 'r1', columnId: 'country', value: 'NO' }]);
        grid.startEditing(1, 'city');
        press(grid, 'ArrowDown');
        expect(labels(grid)).to.deep.equal(CITIES.NO);
      });

      it('holds pastes and fills to the row choices', async () => {
        const { grid, data } = await mountRows();
        grid.focusCell(0, 'city');
        // Row 0 is NO, row 1 is SE: Bergen is a choice of the first only.
        const detail = grid.paste('Bergen\nBergen');
        expect(detail?.applied).to.equal(1);
        expect(data[0].city).to.equal('Bergen');
        expect(data[1].city).to.equal('Stockholm');
        expect(detail?.rejected[0].reason).to.equal('invalid');
      });

      it('works for a plain select, with the editor options as the fallback', async () => {
        const { grid, data } = await mountRows(
          12,
          {},
          {
            city: {
              editor: {
                kind: 'select',
                options: ['Elsewhere'],
                optionsFrom: { field: 'country', map: CITIES },
              },
            },
          },
        );
        grid.startEditing(1, 'city');
        const select = root(grid).querySelector('select[part="editor-input"]') as HTMLSelectElement;
        const shown = () => [...select.options].map((option) => option.label).filter(Boolean);
        expect(shown()).to.deep.equal(CITIES.SE);
        select.selectedIndex = [...select.options].findIndex((option) => option.label === 'Malmö');
        select.dispatchEvent(new Event('change', { bubbles: true }));
        press(grid, 'Enter');
        expect(data[1].city).to.equal('Malmö');
        // A country without a list of its own.
        grid.applyEdits([{ rowId: 'r2', columnId: 'country', value: 'DK' }]);
        grid.startEditing(2, 'city');
        expect(shown()).to.deep.equal(['Elsewhere']);
      });
    });
  });

  describe('date', () => {
    const openCalendar = (grid: AeGrid) => press(grid, 'ArrowDown', { altKey: true });

    it('opens a calendar dialog from the editor and walks it with the keyboard', async () => {
      const { grid, data } = await mountRows(12, { locale: 'en-US' });
      grid.startEditing(0, 'due');
      const control = input(grid);
      expect(control.type).to.equal('date');
      expect(control.value).to.equal('2024-03-15');
      const button = root(grid).querySelector('[part="editor-calendar-button"]') as HTMLElement;
      expect(button.getAttribute('aria-label')).to.equal('Choose a date');
      expect(button.getAttribute('aria-expanded')).to.equal('false');
      expect(dialogOpen(grid)).to.equal(false);

      openCalendar(grid);
      expect(dialogOpen(grid)).to.equal(true);
      const box = dialog(grid) as HTMLElement;
      expect(box.getAttribute('aria-modal')).to.equal('true');
      expect(box.getAttribute('aria-label')).to.equal('Choose a date');
      expect(button.getAttribute('aria-expanded')).to.equal('true');
      const table = box.querySelector('table') as HTMLElement;
      expect(table.getAttribute('role')).to.equal('grid');
      const title = root(grid).getElementById(table.getAttribute('aria-labelledby') as string);
      const monthTitle = (day: string) =>
        new Intl.DateTimeFormat('en-US', {
          month: 'long',
          year: 'numeric',
          timeZone: 'UTC',
        }).format(Date.parse(day));
      expect(title?.textContent).to.equal(monthTitle('2024-03-15'));
      // Focus is on the editor's day, which is the selected one.
      expect(focusedDay(grid)).to.equal('2024-03-15');
      const focusedCell = () => root(grid).activeElement as HTMLElement;
      expect(focusedCell().getAttribute('aria-selected')).to.equal('true');
      expect(focusedCell().getAttribute('aria-label')).to.equal(
        new Intl.DateTimeFormat('en-US', { dateStyle: 'full', timeZone: 'UTC' }).format(
          Date.parse('2024-03-15'),
        ),
      );
      expect(box.querySelectorAll('td[tabindex="0"]').length).to.equal(1);

      let day = Date.parse('2024-03-15');
      const walk = (key: string, to: number, init: KeyboardEventInit = {}) => {
        press(grid, key, init);
        day = to;
        expect(focusedDay(grid), key).to.equal(isoDay(day));
      };
      walk('ArrowRight', day + DAY);
      walk('ArrowDown', day + 7 * DAY);
      walk('ArrowLeft', day - DAY);
      walk('ArrowUp', day - 7 * DAY);
      // en-US weeks start on Sunday: 2024-03-15 is a Friday.
      walk('Home', Date.parse('2024-03-10'));
      walk('End', Date.parse('2024-03-16'));
      walk('PageDown', Date.parse('2024-04-16'));
      expect(title?.textContent).to.equal(monthTitle('2024-04-16'));
      walk('PageUp', Date.parse('2024-03-16'));
      walk('PageUp', Date.parse('2024-02-16'));
      walk('PageDown', Date.parse('2025-02-16'), { shiftKey: true });
      walk('PageUp', Date.parse('2024-02-16'), { shiftKey: true });
      // The end of January has no 31st in February.
      walk('ArrowUp', Date.parse('2024-02-09'));
      walk('PageUp', Date.parse('2024-01-09'));
      for (let i = 0; i < 22; i++) press(grid, 'ArrowRight');
      expect(focusedDay(grid)).to.equal('2024-01-31');
      walk('PageDown', Date.parse('2024-02-29'));
      expect(box.querySelectorAll('td[tabindex="0"]').length).to.equal(1);

      // Space or Enter chooses: the dialog closes, the field has the day and the focus.
      press(grid, 'Enter');
      expect(dialogOpen(grid)).to.equal(false);
      expect(control.value).to.equal('2024-02-29');
      expect(root(grid).activeElement === control).to.equal(true);
      expect(editorOpen(grid)).to.equal(true);
      expect(data[0].due).to.equal('2024-03-15');
      press(grid, 'Enter');
      expect(data[0].due).to.equal('2024-02-29');
    });

    it('keeps Tab inside the dialog and closes on Escape without a change', async () => {
      const { grid, data } = await mountRows();
      grid.startEditing(0, 'due');
      openCalendar(grid);
      const stops: string[] = [];
      const here = () => {
        const el = root(grid).activeElement as HTMLElement;
        return el.tagName === 'TD' ? 'day' : (el.getAttribute('aria-label') as string);
      };
      for (let i = 0; i < 4; i++) {
        stops.push(here());
        press(grid, 'Tab');
      }
      expect(stops).to.deep.equal(['day', 'Previous month', 'Next month', 'day']);
      press(grid, 'Tab', { shiftKey: true });
      expect(here()).to.equal('day');
      press(grid, 'Tab', { shiftKey: true });
      expect(here()).to.equal('Next month');
      // The buttons change the month and keep the focus.
      (root(grid).activeElement as HTMLElement).click();
      expect(here()).to.equal('Next month');
      expect(dialog(grid)!.querySelector('td[tabindex="0"]')!.getAttribute('data-day')).to.equal(
        String(Date.parse('2024-04-15')),
      );
      expect(editorOpen(grid)).to.equal(true);
      press(grid, 'Escape');
      expect(dialogOpen(grid)).to.equal(false);
      expect(editorOpen(grid)).to.equal(true);
      expect(root(grid).activeElement === input(grid)).to.equal(true);
      expect(input(grid).value).to.equal('2024-03-15');
      press(grid, 'Escape');
      expect(editorOpen(grid)).to.equal(false);
      expect(data[0].due).to.equal('2024-03-15');
    });

    it('opens from its button, chooses with a click and is accessible while open', async () => {
      const { grid, data } = await mountRows();
      grid.startEditing(1, 'due');
      const button = root(grid).querySelector('[part="editor-calendar-button"]') as HTMLElement;
      button.click();
      expect(dialogOpen(grid)).to.equal(true);
      await expect(grid).to.be.accessible();
      const target = dialog(grid)!.querySelector(
        `td[data-day="${Date.parse('2024-03-20')}"]`,
      ) as HTMLElement;
      target.click();
      expect(dialogOpen(grid)).to.equal(false);
      expect(input(grid).value).to.equal('2024-03-20');
      expect(live().textContent).to.equal(
        new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeZone: 'UTC' }).format(
          Date.parse('2024-03-20'),
        ),
      );
      // The button toggles.
      button.click();
      expect(dialogOpen(grid)).to.equal(true);
      button.click();
      expect(dialogOpen(grid)).to.equal(false);
      grid.stopEditing();
      expect(data[1].due).to.equal('2024-03-20');
    });

    it('honours min and max: days outside are disabled and the keyboard stops at the bounds', async () => {
      const { grid } = await mountRows(
        12,
        {},
        { due: { editor: { min: '2024-03-10', max: '2024-03-18' } } },
      );
      grid.startEditing(0, 'due');
      openCalendar(grid);
      const days = [...dialog(grid)!.querySelectorAll<HTMLElement>('td')];
      const disabled = days
        .filter((el) => el.getAttribute('aria-disabled') === 'true')
        .map((el) => Number(el.getAttribute('data-day')));
      const expected = days
        .map((el) => Number(el.getAttribute('data-day')))
        .filter((day) => day < Date.parse('2024-03-10') || day > Date.parse('2024-03-18'));
      expect(disabled).to.deep.equal(expected);
      expect(disabled.length).to.equal(days.length - 9);
      for (let i = 0; i < 6; i++) press(grid, 'ArrowRight');
      expect(focusedDay(grid)).to.equal('2024-03-18');
      press(grid, 'PageUp');
      expect(focusedDay(grid)).to.equal('2024-03-10');
      // A disabled day cannot be chosen.
      (
        dialog(grid)!.querySelector(`td[data-day="${Date.parse('2024-03-25')}"]`) as HTMLElement
      ).click();
      expect(dialogOpen(grid)).to.equal(true);
      expect(input(grid).value).to.equal('2024-03-15');
    });

    it('starts the week on the first day of the locale', async () => {
      const firstDay = (locale: string) => {
        const tag = new Intl.Locale(locale) as unknown as {
          getWeekInfo?: () => { firstDay: number };
          weekInfo?: { firstDay: number };
        };
        const info = tag.getWeekInfo ? tag.getWeekInfo() : tag.weekInfo;
        return info ? info.firstDay % 7 : locale === 'en-US' ? 0 : 1;
      };
      for (const locale of ['en-US', 'de-DE']) {
        const { grid } = await mountRows(4, { locale });
        grid.startEditing(0, 'due');
        openCalendar(grid);
        const heads = [...dialog(grid)!.querySelectorAll('th')];
        expect(heads.length).to.equal(7);
        // 2024-03-03 was a Sunday.
        const sample = Date.parse('2024-03-03') + firstDay(locale) * DAY;
        expect(heads[0].getAttribute('abbr'), locale).to.equal(
          new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(sample),
        );
        const firstCell = dialog(grid)!.querySelector('td') as HTMLElement;
        expect(new Date(Number(firstCell.getAttribute('data-day'))).getUTCDay(), locale).to.equal(
          firstDay(locale),
        );
        grid.stopEditing(true);
      }
      expect(firstDay('en-US')).to.equal(0);
      expect(firstDay('de-DE')).to.equal(1);
    });

    it('mirrors the arrow keys in right-to-left', async () => {
      const { grid } = await mountRows(4, { dir: 'rtl' });
      await grid.whenIdle();
      grid.startEditing(0, 'due');
      openCalendar(grid);
      press(grid, 'ArrowLeft');
      expect(focusedDay(grid)).to.equal('2024-03-16');
      press(grid, 'ArrowRight');
      press(grid, 'ArrowRight');
      expect(focusedDay(grid)).to.equal('2024-03-14');
      await expect(grid).to.be.accessible();
    });

    it('edits date and time with kind datetime, keeping the form of the old value', async () => {
      const { grid, data } = await mountRows();
      const seen = edits(grid);
      grid.startEditing(0, 'at');
      const control = input(grid);
      expect(control.type).to.equal('datetime-local');
      expect(control.value).to.equal('2024-03-05T14:30');
      type(grid, '2024-06-01T08:15');
      press(grid, 'Enter');
      expect(data[0].at).to.equal('2024-06-01T08:15:00.000Z');
      expect(seen[0].newValue).to.equal('2024-06-01T08:15:00.000Z');
      // The calendar changes the day and keeps the time of day.
      grid.startEditing(1, 'at');
      openCalendar(grid);
      expect(focusedDay(grid)).to.equal('2024-03-05');
      press(grid, 'ArrowRight');
      press(grid, ' ');
      expect(input(grid).value).to.equal('2024-03-06T14:30');
      press(grid, 'Enter');
      expect(data[1].at).to.equal('2024-03-06T14:30:00.000Z');
      // Emptied: null.
      grid.startEditing(2, 'at');
      type(grid, '');
      press(grid, 'Enter');
      expect(data[2].at).to.equal(null);
      // A pasted instant is held to the same rules.
      grid.focusCell(3, 'at');
      expect(grid.paste('2024-12-24 18:00')?.applied).to.equal(1);
      expect(data[3].at).to.equal('2024-12-24T18:00:00.000Z');
      expect(grid.paste('not a date')?.applied).to.equal(0);
    });

    it('stores epoch milliseconds in a numeric column and enforces min and max', async () => {
      const base = Date.parse('2024-03-05T14:30:00Z');
      const grid = await mount(
        {
          columns: [
            {
              id: 'when',
              type: 'date',
              editable: true,
              width: 220,
              editor: {
                kind: 'datetime',
                min: '2024-01-01T00:00:00Z',
                max: '2024-12-31T23:59:00Z',
              },
            },
          ],
          data: { columns: { when: new Float64Array([base, base]) }, rowCount: 2 },
          editMode: 'apply',
        },
        { width: 400, height: 200 },
      );
      grid.startEditing(0, 'when');
      type(grid, '2025-01-01T00:00');
      press(grid, 'Enter');
      expect(editorOpen(grid)).to.equal(true);
      expect(message(grid)).to.contain('2024-12-31');
      type(grid, '2024-07-04T12:00');
      press(grid, 'Enter');
      const stored = (grid.data as { columns: { when: Float64Array } }).columns.when[0];
      expect(stored).to.equal(Date.parse('2024-07-04T12:00:00Z'));
    });
  });

  describe('time', () => {
    it('edits a time of day as text HH:mm and holds it to min and max', async () => {
      const { grid, data } = await mountRows();
      grid.startEditing(0, 'start');
      const control = input(grid);
      expect(control.type).to.equal('time');
      expect(control.value).to.equal('09:30');
      expect(control.min).to.equal('08:00');
      type(grid, '07:00');
      press(grid, 'Enter');
      expect(editorOpen(grid)).to.equal(true);
      expect(message(grid)).to.contain('08:00');
      type(grid, '17:45');
      press(grid, 'Enter');
      expect(data[0].start).to.equal('17:45');
      // Pastes: a time passes, other text does not.
      grid.focusCell(1, 'start');
      expect(grid.paste('10:05')?.applied).to.equal(1);
      expect(data[1].start).to.equal('10:05');
      expect(grid.paste('25:00')?.applied).to.equal(0);
      expect(grid.paste('19:00')?.applied).to.equal(0);
      expect(data[1].start).to.equal('10:05');
      // The next editor of another kind gets a clean input.
      grid.startEditing(1, 'id');
      grid.startEditing(1, 'country');
      expect(input(grid).type).to.equal('text');
      expect(input(grid).hasAttribute('step')).to.equal(false);
      await expect(grid).to.be.accessible();
    });
  });

  describe('number', () => {
    // Changed by the wave-3 integration, which decided the rule the slice left open: in the
    // editor of a percent column a bare number is a number of percent ("12" is 12 %, stored as
    // 0.12), and the editor shows the value that way. It used to store a bare number as typed.
    it('reads "12,5 %" as 0.125 in a German grid and a bare number as percent', async () => {
      const { grid, data } = await mountRows(12, { locale: 'de-DE' });
      grid.startEditing(0, 'share');
      // The editor shows the number of percent.
      expect(input(grid).value).to.equal('50');
      type(grid, '12,5 %');
      press(grid, 'Enter');
      expect(data[0].share).to.equal(0.125);
      grid.startEditing(1, 'share');
      type(grid, '12,5\u00a0%');
      press(grid, 'Enter');
      expect(data[1].share).to.equal(0.125);
      grid.startEditing(2, 'share');
      type(grid, '25');
      press(grid, 'Enter');
      expect(data[2].share).to.equal(0.25);
      grid.startEditing(5, 'share');
      type(grid, '0,25');
      press(grid, 'Enter');
      expect(data[5].share).to.equal(0.0025);
      // Opened and committed without a change, the value stays what it was.
      grid.startEditing(2, 'share');
      expect(input(grid).value).to.equal('25');
      press(grid, 'Enter');
      expect(data[2].share).to.equal(0.25);
      // A value that arrives without the editor is the number itself: a copied 0.12 is 0.12.
      grid.focusCell(6, 'share');
      grid.paste('0,12');
      expect(data[6].share).to.equal(0.12);
      grid.focusCell(7, 'share');
      grid.paste('12 %');
      expect(data[7].share).to.equal(0.12);
      grid.startEditing(3, 'share');
      type(grid, '%7');
      press(grid, 'Enter');
      expect(data[3].share).to.equal(0.07);
      grid.startEditing(4, 'share');
      type(grid, '12.5 %');
      press(grid, 'Enter');
      // "." groups thousands in German: "12.5" is not a number there.
      expect(editorOpen(grid)).to.equal(true);
      expect(data[4].share).to.equal(0.5);
    });

    it('reads currency text in the column currency and the grid locale', async () => {
      const { grid, data } = await mountRows(12, { locale: 'de-DE' });
      const cases: Array<[string, number]> = [
        ['1.234,50 €', 1234.5],
        ['€ 7', 7],
        ['EUR 8,5', 8.5],
        ['-3,25 €', -3.25],
        ['42', 42],
      ];
      cases.forEach(([text, expected], index) => {
        grid.startEditing(index, 'price');
        type(grid, text);
        press(grid, 'Enter');
        expect(data[index].price, text).to.equal(expected);
      });
      // Another currency's sign is not a number.
      grid.startEditing(6, 'price');
      type(grid, '$5');
      press(grid, 'Enter');
      expect(editorOpen(grid)).to.equal(true);
      grid.stopEditing(true);
      // Pasted text is read the same way.
      grid.focusCell(7, 'price');
      expect(grid.paste('2.000,00 €\n15 %')?.applied).to.equal(2);
      expect(data[7].price).to.equal(2000);
      expect(data[8].price).to.equal(0.15);

      const us = await mountRows(
        3,
        { locale: 'en-US' },
        {
          price: { format: { kind: 'currency', currency: 'USD' } },
        },
      );
      us.grid.startEditing(0, 'price');
      type(us.grid, '$1,234.5');
      press(us.grid, 'Enter');
      expect(us.data[0].price).to.equal(1234.5);
      us.grid.startEditing(1, 'share');
      type(us.grid, '12.5%');
      press(us.grid, 'Enter');
      expect(us.data[1].share).to.equal(0.125);
    });

    it('rounds to precision', async () => {
      const { grid, data } = await mountRows(
        12,
        { locale: 'en-US' },
        {
          price: { editor: { precision: 2 }, format: null as never },
          share: { editor: { precision: 3 } },
        },
      );
      grid.startEditing(0, 'price');
      type(grid, '3.14159');
      press(grid, 'Enter');
      expect(data[0].price).to.equal(3.14);
      grid.startEditing(1, 'price');
      type(grid, '2.675');
      press(grid, 'Enter');
      expect(data[1].price).to.equal(2.68);
      grid.startEditing(2, 'share');
      type(grid, '12.349%');
      press(grid, 'Enter');
      expect(data[2].share).to.equal(0.123);
      // Fills and pastes are rounded too.
      grid.focusCell(3, 'price');
      grid.paste('1.999');
      expect(data[3].price).to.equal(2);
    });

    it('steps with a spinner: arrows, pages, buttons, bounds', async () => {
      const { grid, data } = await mountRows();
      grid.startEditing(0, 'qty');
      const control = input(grid);
      expect(control.getAttribute('role')).to.equal('spinbutton');
      expect(control.getAttribute('aria-valuenow')).to.equal('5');
      expect(control.getAttribute('aria-valuemin')).to.equal('0');
      expect(control.getAttribute('aria-valuemax')).to.equal('20');
      // Keys the spinner uses do not reach the grid.
      // 5 lies between two steps of 2: up is 6, down from there 4 and 2.
      expect(press(grid, 'ArrowUp')).to.equal(false);
      expect(control.value).to.equal('6');
      expect(control.getAttribute('aria-valuenow')).to.equal('6');
      press(grid, 'ArrowDown');
      press(grid, 'ArrowDown');
      expect(control.value).to.equal('2');
      press(grid, 'PageUp');
      expect(control.value).to.equal('20');
      press(grid, 'PageDown');
      expect(control.value).to.equal('0');
      press(grid, 'ArrowDown');
      expect(control.value).to.equal('0');
      const [up, down] = [
        ...root(grid).querySelectorAll<HTMLElement>('[part="editor-spin-button"]'),
      ];
      up.click();
      up.click();
      down.click();
      expect(control.value).to.equal('2');
      expect(root(grid).activeElement === control).to.equal(true);
      await expect(grid).to.be.accessible();
      press(grid, 'Enter');
      expect(data[0].qty).to.equal(2);
      // The next editor is a plain input again.
      grid.startEditing(0, 'price');
      expect(input(grid).hasAttribute('role')).to.equal(false);
      expect(root(grid).querySelector('[part="editor-spin"]')).to.equal(null);
    });

    it('steps a percent column by one point', async () => {
      const { grid, data } = await mountRows(
        4,
        { locale: 'en-US' },
        { share: { editor: { spinner: true, min: 0, max: 1 } } },
      );
      grid.startEditing(0, 'share');
      // (Wave-3 integration: the editor of a percent column shows percent, so 0.51 reads 51.)
      press(grid, 'ArrowUp');
      expect(input(grid).value).to.equal('51');
      press(grid, 'PageUp');
      press(grid, 'Enter');
      expect(data[0].share).to.equal(0.61);
    });
  });

  describe('checkbox', () => {
    it('toggles with Space on the cell, as an edit, without opening an editor or selecting the row', async () => {
      const { grid, data } = await mountRows(12, { selectionMode: 'multiple' });
      const seen = edits(grid);
      grid.focusCell(0, 'done');
      expect(press(grid, ' ')).to.equal(false);
      expect(editorOpen(grid)).to.equal(false);
      expect(data[0].done).to.equal(false);
      expect(seen.length).to.equal(1);
      expect(seen[0].oldValue).to.equal(true);
      expect(seen[0].newValue).to.equal(false);
      expect(seen[0].rowId).to.equal('r0');
      expect(grid.selectedRowIds).to.deep.equal([]);
      expect(cell(grid, 0, 11)!.textContent).to.equal('false');
      press(grid, ' ');
      expect(data[0].done).to.equal(true);
      // One undo step per toggle.
      grid.undo();
      expect(data[0].done).to.equal(false);
      // Space still selects rows from other cells.
      grid.focusCell(1, 'id');
      press(grid, ' ');
      expect(grid.selectedRowIds).to.deep.equal(['r1']);
      // Enter still opens the checkbox editor.
      grid.focusCell(2, 'done');
      press(grid, 'Enter');
      expect(input(grid).type).to.equal('checkbox');
    });

    it('asks first in request mode, can be canceled, and leaves read-only cells alone', async () => {
      const { grid, data } = await mountRows(12, { editMode: 'request', readOnlyField: 'locked' });
      const seen = edits(grid);
      grid.focusCell(0, 'done');
      press(grid, ' ');
      expect(seen.length).to.equal(1);
      expect(data[0].done).to.equal(true);
      grid.editMode = 'apply';
      grid.addEventListener('ae-grid-cell-edit', (event) => event.preventDefault(), { once: true });
      press(grid, ' ');
      expect(seen.length).to.equal(2);
      expect(data[0].done).to.equal(true);
      // Row 3 is read-only.
      grid.focusCell(3, 'done');
      press(grid, ' ');
      expect(seen.length).to.equal(2);
      expect(data[3].done).to.equal(false);
    });

    it('stages the toggle while batch editing', async () => {
      const { grid, data } = await mountRows(12, { editBatch: true });
      grid.focusCell(0, 'done');
      press(grid, ' ');
      await grid.whenIdle();
      expect(data[0].done).to.equal(true);
      expect(grid.pendingCount).to.equal(1);
      expect(cell(grid, 0, 11)!.textContent).to.equal('false');
      expect(grid.commitEdits().committed).to.equal(1);
      expect(data[0].done).to.equal(false);
    });

    it('does not take Space for a plain boolean editor', async () => {
      const { grid, data } = await mountRows(
        12,
        { selectionMode: 'multiple' },
        { done: { editor: undefined } },
      );
      grid.focusCell(0, 'done');
      press(grid, ' ');
      expect(data[0].done).to.equal(true);
      expect(grid.selectedRowIds).to.deep.equal(['r0']);
    });
  });

  describe('robustness', () => {
    it('survives hostile editor JSON', async () => {
      const hostile: Record<string, unknown> = {
        country: { editor: { kind: 'richSelect', options: 'nope', allowCustom: 'yes' } },
        city: { editor: { kind: 'richSelect', optionsFrom: { field: 7, map: [] } } },
        tags: {
          editor: {
            kind: 'richSelect',
            multiple: 1,
            options: [{ value: {} }, () => 1, 'ok', 'ok', { value: 'x', tone: 'loud', label: 9 }],
            optionsFrom: 'x',
          },
        },
        due: { editor: { kind: 'datetime', min: 'never', max: {} } },
        start: { editor: { kind: 'time', min: '99:99', max: 5 } },
        share: { editor: { spinner: 'yes', precision: 'two' } },
        price: { editor: { precision: -4 } },
        qty: { editor: { precision: 99, spinner: true, optionsFrom: { field: 'x', map: {} } } },
        done: { editor: { kind: 'checkbox', options: [1] } },
      };
      const { grid, data } = await mountRows(6, {}, hostile as never);
      // A richSelect without usable options is a text editor.
      grid.startEditing(0, 'country');
      expect(input(grid).hasAttribute('role')).to.equal(false);
      type(grid, 'free');
      press(grid, 'Enter');
      expect(data[0].country).to.equal('free');
      grid.startEditing(0, 'city');
      expect(input(grid).hasAttribute('role')).to.equal(false);
      grid.stopEditing(true);
      // The usable options survive; multiple must be a boolean.
      grid.startEditing(1, 'tags');
      press(grid, 'ArrowDown');
      expect(labels(grid)).to.deep.equal(['ok', '9']);
      expect(listbox(grid).hasAttribute('aria-multiselectable')).to.equal(false);
      expect(options(grid)[1].hasAttribute('data-tone')).to.equal(false);
      grid.stopEditing(true);
      grid.startEditing(0, 'due');
      expect(input(grid).type).to.equal('datetime-local');
      expect(input(grid).min).to.equal('');
      grid.stopEditing(true);
      grid.startEditing(0, 'start');
      expect(input(grid).min).to.equal('');
      grid.stopEditing(true);
      // Precision is clamped to 0..15.
      grid.startEditing(0, 'price');
      type(grid, '2.6');
      press(grid, 'Enter');
      expect(data[0].price).to.equal(3);
      grid.startEditing(0, 'qty');
      type(grid, '1.123456789012345678');
      press(grid, 'Enter');
      expect(data[0].qty).to.equal(1.123456789012346);
      grid.focusCell(0, 'done');
      press(grid, ' ');
      expect(data[0].done).to.equal(false);
    });

    it('caps the choices of a dependent list and never throws on odd map values', async () => {
      const map: Record<string, unknown> = { NO: ['a', 'b'], SE: 'nope', DK: null, X: [[1], {}] };
      const { grid } = await mountRows(
        4,
        {},
        {
          city: {
            editor: {
              kind: 'richSelect',
              options: ['fallback'],
              optionsFrom: { field: 'country', map } as never,
            },
          },
        },
      );
      grid.startEditing(0, 'city');
      press(grid, 'ArrowDown');
      expect(labels(grid)).to.deep.equal(['a', 'b']);
      grid.stopEditing(true);
      // SE has no usable list: an empty one, so nothing can be chosen there.
      grid.startEditing(1, 'city');
      press(grid, 'ArrowDown');
      expect(options(grid).length).to.equal(0);
    });

    it('closes popups when removed from the document and works again when inserted', async () => {
      const { grid, data } = await mountRows();
      const seen = edits(grid);
      const parent = grid.parentElement as HTMLElement;

      grid.startEditing(0, 'country');
      press(grid, 'ArrowDown');
      expect(expanded(grid)).to.equal('true');
      grid.remove();
      expect(root(grid).querySelector('[part~="editor-popup"]')).to.equal(null);
      expect(root(grid).querySelector('[part="editor"]')).to.equal(null);
      // Nothing of the popup listens on the window any more.
      window.dispatchEvent(new Event('scroll'));
      window.dispatchEvent(new Event('resize'));
      parent.append(grid);
      await grid.whenIdle();

      grid.startEditing(0, 'country');
      press(grid, 'ArrowDown');
      press(grid, 'ArrowDown');
      press(grid, 'Enter');
      expect(data[0].country).to.equal('SE');
      expect(seen.length).to.equal(1);

      grid.startEditing(0, 'due');
      press(grid, 'ArrowDown', { altKey: true });
      expect(dialogOpen(grid)).to.equal(true);
      grid.remove();
      parent.append(grid);
      await grid.whenIdle();
      expect(dialog(grid)).to.equal(null);
      grid.startEditing(0, 'due');
      press(grid, 'ArrowDown', { altKey: true });
      press(grid, 'ArrowRight');
      press(grid, 'Enter');
      press(grid, 'Enter');
      expect(data[0].due).to.equal('2024-03-16');
      expect(seen.length).to.equal(2);

      grid.startEditing(0, 'qty');
      expect(root(grid).querySelectorAll('[part="editor-spin-button"]').length).to.equal(2);
      grid.remove();
      parent.append(grid);
      await grid.whenIdle();
      grid.startEditing(0, 'qty');
      press(grid, 'ArrowUp');
      press(grid, 'Enter');
      expect(data[0].qty).to.equal(6);
      expect(seen.length).to.equal(3);

      grid.focusCell(1, 'done');
      press(grid, ' ');
      expect(seen.length).to.equal(4);
      expect(data[1].done).to.equal(true);

      grid.startEditing(1, 'tags');
      press(grid, 'ArrowDown');
      press(grid, 'Enter');
      press(grid, 'Tab');
      expect(data[1].tags).to.deep.equal(['red']);
      expect(seen.length).to.equal(5);
    });

    it('asks for options once per pause after a re-insert', async () => {
      const { grid } = await mountRows(
        6,
        {},
        { country: { editor: { kind: 'richSelect', asyncOptions: true } } },
      );
      const parent = grid.parentElement as HTMLElement;
      let count = 0;
      grid.addEventListener('ae-grid-editor-options-request', () => count++);
      grid.startEditing(0, 'country');
      press(grid, 'ArrowDown');
      // Removed before the request went out: it never does.
      grid.remove();
      parent.append(grid);
      await grid.whenIdle();
      await new Promise((resolve) => setTimeout(resolve, 250));
      expect(count).to.equal(0);
      grid.startEditing(0, 'country');
      const asked = nextEvent<AeGridEditorOptionsRequestEventDetail>(
        grid,
        'ae-grid-editor-options-request',
      );
      press(grid, 'ArrowDown');
      const { requestId } = (await asked).detail;
      await new Promise((resolve) => setTimeout(resolve, 250));
      expect(count).to.equal(1);
      expect(grid.provideEditorOptions(requestId, ['a', 'b'])).to.equal(true);
      expect(labels(grid)).to.deep.equal(['a', 'b']);
    });

    it('guards choices and joined values that look like formulas in copies and CSV', async () => {
      const risky = ['=1+1', '+2', '-3', '@cmd', 'safe'];
      const { grid, data } = await mountRows(
        6,
        {},
        {
          country: { editor: { kind: 'richSelect', options: risky } },
          tags: { editor: { kind: 'richSelect', multiple: true, options: risky } },
        },
      );
      risky.forEach((value, index) => {
        grid.startEditing(index, 'country');
        type(grid, value);
        press(grid, 'Enter');
        expect(data[index].country).to.equal(value);
      });
      grid.startEditing(0, 'tags');
      press(grid, 'Backspace');
      press(grid, 'Backspace');
      press(grid, 'ArrowDown');
      press(grid, 'Enter');
      press(grid, 'ArrowDown');
      press(grid, 'Enter');
      press(grid, 'Tab');
      expect(data[0].tags).to.deep.equal(['=1+1', '+2']);
      grid.applyEdits([{ rowId: 'r1', columnId: 'tags', value: ['-3', 'safe'] }]);

      grid.cellSelection = 'range';
      grid.ranges = [
        { startRow: 0, endRow: 4, startColumn: 'country', endColumn: 'tags' },
      ] as never;
      await grid.whenIdle();
      // Both flavours of a Ctrl+C: plain text and the HTML table.
      grid.clipboardOptions = { guardFormulas: true };
      grid.focusCell(0, 'country');
      const transfer = new DataTransfer();
      (root(grid).activeElement as HTMLElement).dispatchEvent(
        new ClipboardEvent('copy', {
          clipboardData: transfer,
          bubbles: true,
          composed: true,
          cancelable: true,
        }),
      );
      const table = new DOMParser()
        .parseFromString(transfer.getData('text/html'), 'text/html')
        .querySelector('table') as HTMLTableElement;
      const htmlCells = [...table.rows].map((row) => [...row.cells].map((c) => c.textContent));
      expect(htmlCells.map((line) => line[0])).to.deep.equal([
        "'=1+1",
        "'+2",
        "'-3",
        "'@cmd",
        'safe',
      ]);
      expect(htmlCells[0][2]).to.equal("'=1+1, +2");
      expect(htmlCells[1][2]).to.equal("'-3, safe");
      expect(transfer.getData('text/plain').split('\n')[0].split('\t')[2]).to.equal("'=1+1, +2");
      const copied = await grid.copy({ guardFormulas: true, html: true });
      const lines = copied.text.split(/\r?\n/).map((line) => line.split('\t'));
      expect(lines.map((line) => line[0])).to.deep.equal(["'=1+1", "'+2", "'-3", "'@cmd", 'safe']);
      expect(lines[0][2]).to.equal("'=1+1, +2");
      expect(lines[1][2]).to.equal("'-3, safe");
      const unguarded = await grid.copy({ guardFormulas: false });
      expect(unguarded.text.split(/\r?\n/)[0].split('\t')[0]).to.equal('=1+1');

      const csv = await (await grid.exportCsv({ scope: 'range' })).text();
      const records = csv.trim().split('\r\n');
      expect(records[1].startsWith("'=1+1,")).to.equal(true);
      expect(records[1]).to.contain(`"'=1+1, +2"`);
      expect(records[2].startsWith("'+2,")).to.equal(true);
      expect(records[2]).to.contain(`"'-3, safe"`);
      expect(records[3].startsWith("'-3,")).to.equal(true);
      expect(records[4].startsWith("'@cmd,")).to.equal(true);
      expect(records[5].startsWith('safe,')).to.equal(true);
    });
  });

  describe('one million rows', () => {
    it('edits the last row with a richSelect and a spinner', async function () {
      this.timeout(120000);
      const { data, columns } = columnar(1_000_000, 4);
      const choices = [];
      for (let i = 0; i < 1000; i++) choices.push({ value: i, label: `Choice ${i}` });
      const defs = columns.map((column, index) => ({
        ...column,
        editable: true,
        editor:
          index === 1
            ? { kind: 'richSelect' as const, options: choices, allowCustom: true }
            : index === 2
              ? { spinner: true }
              : undefined,
      }));
      const grid = await mount(
        { columns: defs, data, editMode: 'apply' },
        { width: 700, height: 400 },
      );
      const last = 999_999;
      grid.focusCell(last, 'c1');
      await grid.whenIdle();
      expect(grid.startEditing(last, 'c1')).to.equal(true);
      type(grid, 'choice 77');
      expect(activeLabel(grid)).to.equal('Choice 77');
      press(grid, 'Enter');
      expect((data.columns.c1 as Float64Array)[last]).to.equal(77);
      const before = (data.columns.c2 as Float64Array)[last];
      grid.startEditing(last, 'c2');
      press(grid, 'ArrowUp');
      press(grid, 'Enter');
      expect((data.columns.c2 as Float64Array)[last]).to.equal(before + 1);
      // The DOM stays a window of rows.
      expect(root(grid).querySelectorAll('[role="row"]').length).to.be.lessThan(60);
      await scrollTo(grid, 0);
      expect(root(grid).querySelector('[part~="editor-popup"]')).to.equal(null);
    });
  });
});
