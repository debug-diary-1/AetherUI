import { expect } from '@open-wc/testing';
import { defineAeGrid } from '@aetherui-kit/grid';
import type { AeGrid } from '@aetherui-kit/grid';
import { AgentUiValidationError, renderAgentUi, validateAgentUi } from '../src/index';
import type { AgentUiAction } from '../src/index';
import { checkFormula } from '../src/formula-check';

defineAeGrid();

const PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const columns = [
  { id: 'id', header: 'Order' },
  { id: 'customer', header: 'Customer' },
  { id: 'status', header: 'Status' },
  { id: 'amount', header: 'Amount', type: 'number' },
];
const data = [
  { id: 'o-1', customer: 'Acme', status: 'open', amount: 1200, qty: 3, price: 400 },
  { id: 'o-2', customer: 'Borealis', status: 'blocked', amount: 560, qty: 2, price: 280 },
  { id: 'o-3', customer: 'Cobalt', status: 'closed', amount: 2310, qty: 7, price: 330 },
];
const base = { ariaLabel: 'Orders', rowId: 'id', columns, data };

const grid = (props: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  version: '1',
  root: { component: 'ae-grid', props, ...extra },
});

/** What a document is rejected with, as `code path`; empty when it is valid. */
function rejection(input: unknown): string {
  const result = validateAgentUi(input);
  return result.ok ? '' : result.issues.map((issue) => `${issue.code} ${issue.path}`).join('; ');
}

const list = <T>(length: number, item: (index: number) => T): T[] =>
  Array.from({ length }, (_, i) => item(i));
const at = (path: string) => `$.root.props.${path}`;
/** `count` accepted, `count + 1` refused at `path` with `code`. */
function cap(
  label: string,
  count: number,
  build: (count: number) => Record<string, unknown>,
  path: string,
  code = 'limit-exceeded',
): void {
  expect(rejection(grid({ ...base, ...build(count) })), `${label}: ${count}`).to.equal('');
  expect(rejection(grid({ ...base, ...build(count + 1) })), `${label}: ${count + 1}`).to.equal(
    `${code} ${at(path)}`,
  );
}
const withColumn = (column: Record<string, unknown>) => ({
  columns: [...columns, { id: 'extra', ...column }],
});

describe('@aetherui-kit/agent with <ae-grid>: third wave', () => {
  let surface: HTMLElement;

  beforeEach(() => {
    surface = document.createElement('div');
    surface.style.cssText = 'width:1000px;height:400px';
    document.body.append(surface);
  });

  afterEach(() => surface.remove());

  const shadow = (element: HTMLElement) => element.shadowRoot as ShadowRoot;
  const cellOf = (element: AeGrid, row: number, column: string) =>
    element.getCellElement(row, column) as HTMLElement;
  const cellText = (element: AeGrid, row: number, column: string) =>
    (cellOf(element, row, column).textContent ?? '').trim();
  const rowIdsOf = (element: AeGrid) =>
    list(element.rowCount, (index) => element.getRow(index)?.rowId);
  const menuItems = (element: AeGrid) =>
    [...shadow(element).querySelectorAll<HTMLElement>('[role="menuitem"]')].map((item) => ({
      item,
      text: (item.textContent ?? '').trim(),
    }));

  async function render(input: unknown, actions: AgentUiAction[] = []) {
    const rendered = renderAgentUi(surface, input, {
      allowedComponents: ['ae-grid'],
      onAction: (action) => actions.push(action),
    });
    const element = rendered.element as AeGrid;
    await element.whenIdle();
    return { rendered, element };
  }

  /** The text a copy of the given range puts on the clipboard. */
  async function copied(element: AeGrid, startColumn: string, endColumn = startColumn) {
    element.focusCell(0, startColumn);
    element.ranges = [{ startRow: 0, endRow: element.rowCount - 1, startColumn, endColumn }];
    await element.whenIdle();
    const event = new ClipboardEvent('copy', {
      clipboardData: new DataTransfer(),
      bubbles: true,
      composed: true,
      cancelable: true,
    });
    (shadow(element).activeElement ?? element).dispatchEvent(event);
    await element.whenIdle();
    return event.clipboardData?.getData('text/plain') ?? '';
  }

  describe('limits', () => {
    it('caps the choices of an editor', () => {
      const options = (count: number) => list(count, (index) => ({ value: `v${index}` }));
      const editor = (value: Record<string, unknown>) =>
        withColumn({ editable: true, editor: value });
      cap(
        'richSelect options',
        1000,
        (count) => editor({ kind: 'richSelect', options: options(count) }),
        'columns[4].editor.options',
      );
      cap(
        'select options',
        200,
        (count) => editor({ kind: 'select', options: options(count) }),
        'columns[4].editor.options',
      );
      cap(
        'dependent lists',
        200,
        (count) =>
          editor({
            kind: 'richSelect',
            optionsFrom: {
              field: 'customer',
              map: Object.fromEntries(list(count, (index) => [`k${index}`, ['a']])),
            },
          }),
        'columns[4].editor.optionsFrom.map',
      );
      cap(
        'dependent choices',
        200,
        (count) =>
          editor({
            kind: 'select',
            optionsFrom: { field: 'customer', map: { Acme: list(count, (index) => `v${index}`) } },
          }),
        'columns[4].editor.optionsFrom.map.Acme',
      );
      cap(
        'description',
        300,
        (count) =>
          editor({ kind: 'richSelect', options: [{ value: 'a', description: 'x'.repeat(count) }] }),
        'columns[4].editor.options[0].description',
      );
      cap(
        'precision',
        15,
        (count) => editor({ kind: 'number', precision: count }),
        'columns[4].editor.precision',
      );
    });

    it('caps the cell menu', () => {
      const custom = (index: number) => ({ id: `item-${index}`, label: `Item ${index}` });
      cap(
        'items of one menu',
        100,
        (count) => ({ contextMenu: { items: list(count, custom) } }),
        'contextMenu.items',
      );
      // Submenus count towards the same hundred.
      cap(
        'items of all menus',
        100,
        (count) => ({
          contextMenu: {
            items: [...list(59, custom), { label: 'More', items: list(count - 60, custom) }],
          },
        }),
        'contextMenu.items',
      );
      cap(
        'label',
        100,
        (count) => ({ contextMenu: { items: [{ id: 'a', label: 'x'.repeat(count) }] } }),
        'contextMenu.items[0].label',
      );
      cap(
        'id',
        64,
        (count) => ({ contextMenu: { items: [{ id: 'x'.repeat(count), label: 'A' }] } }),
        'contextMenu.items[0].id',
      );
      const nested = (levels: number): unknown[] =>
        levels === 1 ? ['copy'] : [{ label: `Level ${levels}`, items: nested(levels - 1) }];
      expect(rejection(grid({ ...base, contextMenu: { items: nested(3) } }))).to.equal('');
      expect(rejection(grid({ ...base, contextMenu: { items: nested(4) } }))).to.equal(
        `invalid-property ${at('contextMenu.items[0].items[0].items[0].items')}`,
      );
      for (const [item, expected] of [
        ['paste', ''],
        ['runScript', `invalid-property ${at('contextMenu.items[0]')}`],
        [{ id: 'a', label: 'A', icon: 'star' }, ''],
        [
          { id: 'a', label: 'A', icon: 'x" onload="' },
          `invalid-property ${at('contextMenu.items[0].icon')}`,
        ],
        [
          { id: 'a', label: 'A', onClick: 'alert(1)' },
          `unknown-property ${at('contextMenu.items[0].onClick')}`,
        ],
        [{ id: 'a' }, `invalid-property ${at('contextMenu.items[0].label')}`],
        [{ label: 'A', items: [], id: 'a' }, `unknown-property ${at('contextMenu.items[0].id')}`],
        [7, `invalid-property ${at('contextMenu.items[0]')}`],
      ] as Array<[unknown, string]>) {
        expect(
          rejection(grid({ ...base, contextMenu: { items: [item] } })),
          JSON.stringify(item),
        ).to.equal(expected);
      }
    });

    it('caps find, notes and the row filter', () => {
      cap('query', 1000, (count) => ({ find: { query: 'x'.repeat(count) } }), 'find.query');
      cap(
        'find columns',
        1000,
        (count) => ({ find: { query: 'a', columns: list(count, () => 'customer') } }),
        'find.columns',
      );
      const note = (index: number) => ({ rowId: `o-${index}`, columnId: 'amount', text: 'n' });
      cap('notes', 1000, (count) => ({ notes: list(count, note) }), 'notes');
      cap(
        'note text',
        2000,
        (count) => ({ notes: [{ ...note(1), text: 'x'.repeat(count) }] }),
        'notes[0].text',
      );
      cap(
        'author',
        100,
        (count) => ({ notes: [{ ...note(1), author: 'x'.repeat(count) }] }),
        'notes[0].author',
      );
      cap(
        'row filter ids',
        10_000,
        (count) => ({ rowFilter: { ids: list(count, (index) => `o-${index}`) } }),
        'rowFilter.ids',
      );
      expect(rejection(grid({ ...base, rowFilter: { ids: ['o-1'], mode: 'only' } }))).to.equal(
        `invalid-property ${at('rowFilter.mode')}`,
      );
    });

    it('caps an advanced filter where the grid does', () => {
      const condition = { column: 'amount', kind: 'number', op: 'gt', value: 1 };
      const nest = (levels: number): Record<string, unknown> =>
        levels === 1
          ? { op: 'and', conditions: [condition] }
          : { op: 'or', conditions: [nest(levels - 1)] };
      const deepest =
        'conditions[0].conditions[0].conditions[0].conditions[0].conditions[0].conditions';
      for (const name of ['advancedFilter', 'view.advancedFilter']) {
        const set = (value: unknown) =>
          name === 'advancedFilter'
            ? { advancedFilter: value }
            : { view: { advancedFilter: value } };
        expect(rejection(grid({ ...base, ...set(nest(5)) })), name).to.equal('');
        expect(rejection(grid({ ...base, ...set(nest(6)) })), name).to.equal(
          `invalid-property ${at(`${name}.${deepest}`)}`,
        );
        // The outermost group is the grid's two hundredth entry.
        const flat = (count: number) => ({ op: 'or', conditions: list(count, () => condition) });
        expect(rejection(grid({ ...base, ...set(flat(199)) })), name).to.equal('');
        expect(rejection(grid({ ...base, ...set(flat(200)) })), name).to.equal(
          `limit-exceeded ${at(name)}`,
        );
      }
      const one = (entry: unknown) =>
        rejection(grid({ ...base, advancedFilter: { op: 'and', conditions: [entry] } }));
      const entry = at('advancedFilter.conditions[0]');
      expect(one({ column: 'status', op: 'contains', value: 'o' })).to.equal('');
      expect(one({ column: 'status', kind: 'set', values: ['open', null] })).to.equal('');
      expect(one({ op: 'not', conditions: [condition] })).to.equal('');
      expect(one({ ...condition, op: 'top', value: 3 })).to.equal(`invalid-property ${entry}.op`);
      expect(one({ ...condition, column: 'nope' })).to.equal(`unknown-reference ${entry}.column`);
      expect(one({ kind: 'number', op: 'gt', value: 1 })).to.equal(
        `invalid-property ${entry}.column`,
      );
      expect(one({ ...condition, kind: 'compound' })).to.equal(`invalid-property ${entry}.kind`);
      expect(one({ op: 'xor', conditions: [condition] })).to.equal(`invalid-property ${entry}.op`);
      expect(one({ ...condition, test: 'row => true' })).to.equal(`unknown-property ${entry}.test`);
      expect(
        rejection(grid({ ...base, advancedFilter: { op: 'not', conditions: [condition] } })),
      ).to.equal(`invalid-property ${at('advancedFilter.op')}`);
      expect(
        rejection(
          grid({
            ...base,
            advancedFilter: { op: 'and', conditions: [condition] },
            view: { advancedFilter: { op: 'and', conditions: [condition] } },
          }),
        ),
      ).to.equal(`conflicting-properties ${at('advancedFilter')}`);
    });

    it('caps the cell renderers', () => {
      const cell = (value: Record<string, unknown>) => withColumn({ cell: value });
      cap(
        'tone map',
        200,
        (count) =>
          cell({
            kind: 'badge',
            toneMap: Object.fromEntries(list(count, (index) => [`k${index}`, 'info'])),
          }),
        'columns[4].cell.toneMap',
      );
      cap(
        'template',
        2048,
        (count) =>
          cell({ kind: 'link', hrefTemplate: `https://a.example/${'x'.repeat(count - 18)}` }),
        'columns[4].cell.hrefTemplate',
      );
      cap(
        'button label',
        100,
        (count) => cell({ kind: 'button', label: 'x'.repeat(count) }),
        'columns[4].cell.label',
      );
      cap(
        'button action',
        64,
        (count) => cell({ kind: 'button', action: 'x'.repeat(count) }),
        'columns[4].cell.action',
      );
      cap('rating', 10, (count) => cell({ kind: 'rating', max: count }), 'columns[4].cell.max');
      cap(
        'image size',
        96,
        (count) => cell({ kind: 'image', size: count }),
        'columns[4].cell.size',
      );
      expect(rejection(grid({ ...base, ...cell({ kind: 'image', size: 11 }) }))).to.equal(
        `limit-exceeded ${at('columns[4].cell.size')}`,
      );
      expect(
        rejection(grid({ ...base, ...cell({ kind: 'progress', min: -1e15, max: 1e15 }) })),
      ).to.equal('');
      expect(rejection(grid({ ...base, ...cell({ kind: 'progress', max: 1.1e15 }) }))).to.equal(
        `limit-exceeded ${at('columns[4].cell.max')}`,
      );
      for (const [value, expected] of [
        [{ kind: 'custom', name: 'initials' }, `invalid-property ${at('columns[4].cell.kind')}`],
        [
          { kind: 'html', html: '<img src=x onerror=alert(1)>' },
          `invalid-property ${at('columns[4].cell.kind')}`,
        ],
        [{ kind: 'link', target: '_top' }, `invalid-property ${at('columns[4].cell.target')}`],
        [{ kind: 'badge', tone: 'red' }, `invalid-property ${at('columns[4].cell.tone')}`],
        [{ kind: 'text', render: 'v => v' }, `unknown-property ${at('columns[4].cell.render')}`],
        [
          { kind: 'sparkline', variant: 'pie' },
          `invalid-property ${at('columns[4].cell.variant')}`,
        ],
      ] as Array<[Record<string, unknown>, string]>) {
        expect(rejection(grid({ ...base, ...cell(value) })), JSON.stringify(value)).to.equal(
          expected,
        );
      }
      expect(rejection(grid({ ...base, allowCustomCells: true }))).to.equal(
        `unknown-property ${at('allowCustomCells')}`,
      );
    });

    it('keeps what needs code in the page out of editors', () => {
      const editor = (value: Record<string, unknown>) =>
        rejection(grid({ ...base, ...withColumn({ editable: true, editor: value }) }));
      expect(editor({ kind: 'richSelect', asyncOptions: true })).to.equal(
        `unknown-property ${at('columns[4].editor.asyncOptions')}`,
      );
      expect(editor({ kind: 'richSelect', multiple: true })).to.equal(
        `unknown-property ${at('columns[4].editor.multiple')}`,
      );
      expect(editor({ kind: 'time', min: '08:00', max: '18:30:15' })).to.equal('');
      expect(editor({ kind: 'checkbox' })).to.equal('');
      expect(editor({ kind: 'datetime', min: '2025-01-01T08:00:00Z' })).to.equal('');
      expect(editor({ kind: 'number', spinner: true, precision: 2 })).to.equal('');
      expect(
        editor({
          kind: 'richSelect',
          allowCustom: true,
          options: [{ value: 'a', tone: 'info', group: 'G' }],
        }),
      ).to.equal('');
      expect(editor({ kind: 'colour' })).to.equal(
        `invalid-property ${at('columns[4].editor.kind')}`,
      );
      expect(
        editor({ kind: 'select', optionsFrom: { field: 'customer', map: { constructor: ['a'] } } }),
      ).to.equal(`unsafe-key ${at('columns[4].editor.optionsFrom.map.constructor')}`);
      expect(
        editor({ kind: 'select', optionsFrom: { field: 'a.__proto__.b', map: { Acme: ['a'] } } }),
      ).to.equal(`unsafe-key ${at('columns[4].editor.optionsFrom.field')}`);
    });
  });

  describe('formulas', () => {
    const formula = (text: string) => withColumn({ formula: text });
    const where = at('columns[4].formula');

    it('caps a formula where the grid does', () => {
      const sum = (terms: number) => list(terms, () => '1').join('+');
      // n terms and n - 1 operators.
      expect(rejection(grid({ ...base, ...formula(sum(250)) }))).to.equal('');
      expect(rejection(grid({ ...base, ...formula(sum(251)) }))).to.equal(
        `limit-exceeded ${where}`,
      );
      cap('length', 1000, (count) => formula(`"${'x'.repeat(count - 2)}"`), 'columns[4].formula');
      const parens = (depth: number) => `${'('.repeat(depth)}1${')'.repeat(depth)}`;
      cap('nesting', 48, (count) => formula(parens(count)), 'columns[4].formula');
      const call = (count: number) => `MAX(${list(count, () => '1').join(',')})`;
      expect(rejection(grid({ ...base, ...formula(call(50)) }))).to.equal('');
      expect(rejection(grid({ ...base, ...formula(call(51)) }))).to.equal(
        `invalid-property ${where}`,
      );

      const chain = (length: number) => ({
        columns: [
          ...columns,
          ...list(length, (index) => ({
            id: `c${index}`,
            formula: index === 0 ? '[amount] + 1' : `[c${index - 1}] + 1`,
          })),
        ],
      });
      expect(rejection(grid({ ...base, ...chain(16) }))).to.equal('');
      expect(rejection(grid({ ...base, ...chain(17) }))).to.equal(
        `limit-exceeded ${at('columns[20].formula')}`,
      );
      const many = (count: number) => ({
        columns: [
          ...columns,
          ...list(count, (index) => ({ id: `c${index}`, formula: '[amount] * 2' })),
        ],
      });
      expect(rejection(grid({ ...base, ...many(64) }))).to.equal('');
      expect(rejection(grid({ ...base, ...many(65) }))).to.equal(
        `limit-exceeded ${at('columns[68].formula')}`,
      );
    });

    it('bounds what the formulas of a document cost over all its rows', () => {
      // The grid's estimate (formula-cost.ts), for R rows of 2,000 characters with letters
      // beyond U+00FF, whose case counts four steps a character: [t] R steps; LOWER R + 8,000R;
      // UPPER R + 8,000R; LEN R, and the 8R its results hold: 16,012R a column, 160,120R for
      // ten. The tenth goes over.
      const costly = (rows: number) => ({
        columns: [
          { id: 't' },
          ...list(10, (index) => ({ id: `c${index}`, formula: 'LEN(UPPER(LOWER([t])))' })),
        ],
        data: list(rows, () => ({ t: 'ж'.repeat(2000) })),
      });
      cap('work', 3122, costly, 'columns[10].formula');
      // In plain text a change of case counts one step a character: 5,000 rows fit.
      expect(
        rejection(
          grid({ ...base, ...costly(1), data: list(5000, () => ({ t: 'x'.repeat(2000) })) }),
        ),
      ).to.equal('');
      // The same formulas over short text cost next to nothing.
      expect(
        rejection(grid({ ...base, ...costly(5000), data: list(5000, () => ({ t: 'abc' })) })),
      ).to.equal('');
      // Columnar rows count as rows too.
      const columnar = (rows: number) => ({
        ...costly(1),
        data: { columns: { t: list(rows, () => 'ж'.repeat(2000)) } },
      });
      cap('work, columnar', 3122, columnar, 'columns[10].formula');
      // Text written in the formula is read like text of the rows: one step, the 4 * 900 of
      // UPPER and the 8 that LEN gives make 3,611R a column with their calls.
      const written = (rows: number) => ({
        columns: [
          { id: 't' },
          ...list(64, (index) => ({
            id: `c${index}`,
            formula: `LEN(UPPER("${'ж'.repeat(900)}"))`,
          })),
        ],
        data: list(rows, () => ({ t: 'abc' })),
      });
      cap('work on text of the formula', 2163, written, 'columns[64].formula');
      // A number in a text column is as long as it is written: 18 characters here, not 8.
      // CONCAT of fifty: R + 50 * (R + 18R) and the 900R it gives, 1,851R a column; with
      // numbers of 8 digits 851R. Sixty-four columns over 5,000 rows.
      const numbers = (value: number) =>
        rejection(
          grid({
            ...base,
            columns: [
              { id: 't' },
              ...list(64, (index) => ({
                id: `c${index}`,
                formula: `CONCAT(${list(50, () => '[t]').join(',')})`,
              })),
            ],
            data: list(5000, () => ({ t: value })),
          }),
        );
      expect(numbers(12345678)).to.equal('');
      expect(numbers(0.1234567890123456)).to.equal(`limit-exceeded ${at('columns[55].formula')}`);
    });

    it('bounds what one row of a formula costs, as the grid does', () => {
      // One row: [long] is 32,000 characters with letters beyond U+00FF. Every UPPER reads
      // them at 4 steps each, so sixteen of them and LEN take 16 * 128,001 + 2 = 2,048,018
      // steps, and seventeen 2,176,019: over the 2,097,152 the grid computes for one row. All
      // rows together stay far below the budget of a document.
      const nested = (count: number) => ({
        columns: [
          { id: 't' },
          { id: 'long', type: 'text', formula: `CONCAT(${list(16, () => '[t]').join(',')})` },
          { id: 'deep', formula: `LEN(${'UPPER('.repeat(count)}[long]${')'.repeat(count)})` },
        ],
        data: [{ t: 'ж'.repeat(2000) }],
      });
      cap('case changes in one row', 16, nested, 'columns[2].formula');
      // A formula gives numbers unless its column says text, and a number is read as 8
      // characters: without the type, [long] is cheap to read however often.
      const untyped = nested(40);
      expect(
        rejection(
          grid({ ...base, ...untyped, columns: untyped.columns.map(({ type: _type, ...c }) => c) }),
        ),
      ).to.equal('');
      // The message names the bound that was passed.
      const result = validateAgentUi(grid({ ...base, ...nested(17) }));
      expect(result.ok ? '' : result.issues[0].message).to.match(
        /^One row of a calculated column takes at most 2,097,152 steps .* about 2,176,019 /,
      );
    });

    it('measures a document without rows for the rows an application may assign', () => {
      // It is measured for the 5,000 rows a document could carry, with text 64 characters long.
      const joined = {
        columns: [
          { id: 't' },
          { id: 'long', type: 'text', formula: `CONCAT(${list(16, () => '[t]').join(',')})` },
          ...list(60, (index) => ({
            id: `c${index}`,
            formula: `LEN(${'UPPER('.repeat(40)}[long]${')'.repeat(40)})`,
          })),
        ],
      };
      const result = validateAgentUi(grid({ ariaLabel: 'Later', ...joined }));
      expect(result.ok ? [] : result.issues.map((issue) => `${issue.code} ${issue.path}`)).to.eql([
        `limit-exceeded ${at('columns[2].formula')}`,
      ]);
      expect(result.ok ? '' : result.issues[0].message).to.match(
        /at most 500,000,000 steps over all its rows .* for 5,000 rows the application may assign/,
      );
      const later = (count: number, typed: boolean) =>
        rejection(
          grid({
            ariaLabel: 'Later',
            columns: [
              { id: 'price', ...(typed ? { type: 'number' } : {}) },
              { id: 'qty', ...(typed ? { type: 'number' } : {}) },
              ...list(count, (index) => ({ id: `c${index}`, formula: '[price] * [qty] * 1.2' })),
            ],
          }),
        );
      expect(later(64, true)).to.equal('');
      expect(later(64, false)).to.equal('');
      // A sum of [a], R being 5,000 rows. When [a] may hold text of 64 characters: the first
      // "+" is R + 65R + 65R, every further one R + 8R + 65R more, and the result holds 8R:
      // 287R a column for four parts and 74R for each part more: 1,545R for 21 parts, 1,619R
      // for 22. Sixty-four columns of 21 fit; of 22, the sixty-second goes over. When [a] holds
      // numbers, 22 parts are 387R a column.
      const wide = (parts: number, typed: boolean) =>
        rejection(
          grid({
            ariaLabel: 'Later',
            columns: [
              { id: 'a', ...(typed ? { type: 'number' } : {}) },
              ...list(64, (index) => ({
                id: `c${index}`,
                formula: list(parts, () => '[a]').join('+'),
              })),
            ],
          }),
        );
      expect(wide(21, false)).to.equal('');
      expect(wide(22, false)).to.equal(`limit-exceeded ${at('columns[62].formula')}`);
      expect(wide(22, true)).to.equal('');
      // Arithmetic on numbers has room: 87 values and their 86 operators in each of the 64
      // columns over 5,000 rows fit (1,557R a column), 88 values do not (1,575R).
      expect(wide(87, true)).to.equal('');
      expect(wide(88, true)).to.equal(`limit-exceeded ${at('columns[64].formula')}`);
    });

    it('refuses what is not a formula, unknown names and circles', () => {
      for (const [text, expected] of [
        ['[amount] * 2', ''],
        ['IF([amount] >= 1000, "large", "small")', ''],
        ['=SUM(A1:A9)', `invalid-property ${where}`],
        ['alert(1)', `invalid-property ${where}`],
        ['[amount].constructor', `invalid-property ${where}`],
        ['EVAL("1")', `invalid-property ${where}`],
        ['ROUND()', `invalid-property ${where}`],
        ['[vat] * 2', `unknown-reference ${where}`],
        ['[__proto__] + 1', `unknown-reference ${where}`],
        ['[extra] + 1', `invalid-property ${where}`],
        ['', `invalid-property ${where}`],
      ] as Array<[string, string]>) {
        expect(rejection(grid({ ...base, ...formula(text) })), text).to.equal(expected);
      }
      expect(
        rejection(
          grid({
            ...base,
            columns: [...columns, { id: 'a', formula: '[b] + 1' }, { id: 'b', formula: '[a] * 2' }],
          }),
        ),
      ).to.equal(
        `invalid-property ${at('columns[4].formula')}; invalid-property ${at('columns[5].formula')}`,
      );
    });

    it('reads a formula exactly as the grid does', async () => {
      const formulas = [
        '1 + 2 * 3',
        '-[amount] ^ 2',
        '[amount] % 3',
        '(1 + 2) * [amount] / 4 - 5',
        '"a" & "b"',
        '\'single\' & "double"',
        '"an ""escaped"" quote"',
        'NOT [amount] > 3 AND 1 = 1 OR 2 <> 3',
        '1 <= 2',
        '1 >= 2',
        '1 != 2',
        '1 == 2',
        'TRUE AND FALSE',
        'true and false',
        'if([amount] > 1, 1, 2)',
        'IF([amount] > 1, 1)',
        'IF(1)',
        'IF(1, 2, 3, 4)',
        'ROUND([amount], 2)',
        'ROUND([amount])',
        'ROUND(1, 2, 3)',
        'MIN()',
        'COALESCE([amount], 0)',
        'CONCAT("a", 1, [status])',
        'LEFT("abc")',
        'MID("abc", 1)',
        'MID("abc", 1, 2)',
        'DATEDIFF("2024-01-01", "2024-03-01", "months")',
        'ISBLANK([status])',
        'SUM(1, 2)',
        'amount * 2',
        '[amount',
        '[] + 1',
        '[amount]]',
        '1 +',
        '* 2',
        '1 2',
        '1e3 + .5',
        '1.2.3',
        '0x10',
        '1,5',
        '(1',
        '1)',
        '"unterminated',
        '[amount] [status]',
        '1 + + 2',
        '- - 1',
        'NOT NOT 1',
        '1 = = 2',
        '@amount',
        '[amount]; 1',
        'IF(1, 2,)',
        'ROUND (1)',
        'null',
        'NULL + 1',
        '  1  ',
        '1\n+\n2',
        'LEN("😀")',
        ...[46, 47, 48, 49, 50].flatMap((depth) => [
          `${'('.repeat(depth)}1${')'.repeat(depth)}`,
          `${'-'.repeat(depth)}1`,
          `${'NOT '.repeat(depth)}1`,
          `${'ABS('.repeat(depth)}1${')'.repeat(depth)}`,
          `${'IF(1, '.repeat(depth)}1${', 2)'.repeat(depth)}`,
        ]),
        Array.from({ length: 250 }, () => '1').join('+'),
        Array.from({ length: 251 }, () => '1').join('+'),
        `MAX(${Array.from({ length: 50 }, () => '1').join(',')})`,
        `MAX(${Array.from({ length: 51 }, () => '1').join(',')})`,
        `"${'x'.repeat(998)}"`,
        `"${'x'.repeat(999)}"`,
        '[été] + 1',
      ];
      const { element } = await render(
        grid({
          ...base,
          columns: [
            { id: 'amount', type: 'number' },
            { id: 'status' },
            { id: 'été', type: 'number' },
          ],
        }),
      );
      const refused = new Set([
        'syntax',
        'unknown-function',
        'arguments',
        'too-long',
        'too-complex',
      ]);
      for (const text of formulas) {
        element.columns = [
          { id: 'amount', type: 'number' },
          { id: 'status' },
          { id: 'été', type: 'number' },
          { id: 'f', formula: text },
        ];
        await element.whenIdle();
        const byGrid = !element.formulaIssues.some((issue) => refused.has(issue.code));
        expect(checkFormula(text).ok, JSON.stringify(text)).to.equal(byGrid);
      }
    });

    it('computes calculated columns and reports their issues as an action', async () => {
      const actions: AgentUiAction[] = [];
      const { element } = await render(
        grid(
          {
            ...base,
            columns: [
              ...columns,
              { id: 'qty', type: 'number' },
              { id: 'price', type: 'number' },
              { id: 'net', header: 'Net', formula: '[price] * [qty]' },
              { id: 'size', type: 'text', formula: 'IF([net] >= 1000, "large", "small")' },
            ],
          },
          { actions: { 'ae-grid-formula-issues': 'formula-issues' } },
        ),
        actions,
      );
      expect(element.formulaIssues).to.deep.equal([]);
      expect(list(3, (index) => cellText(element, index, 'size'))).to.deep.equal([
        'large',
        'small',
        'large',
      ]);
      expect(cellText(element, 1, 'net')).to.equal('560');
    });

    it('guards the text a formula builds when it is copied', async () => {
      const { element } = await render(
        grid({
          ...base,
          cellSelection: 'range',
          columns: [
            { id: 'customer' },
            { id: 'cmd', type: 'text', formula: 'CONCAT("=1+", [customer])' },
            { id: 'plus', type: 'text', formula: 'CONCAT("+", [customer])' },
          ],
        }),
      );
      expect(cellText(element, 0, 'cmd')).to.equal('=1+Acme');
      const text = await copied(element, 'cmd', 'plus');
      const fields = text.split('\n').flatMap((line) => line.split('\t'));
      expect(fields).to.have.length(6);
      for (const field of fields) expect(field, field).to.match(/^"?'[=+]/);
    });
  });

  describe('addresses', () => {
    const link = (cell: Record<string, unknown>, rows: unknown[] = data) => ({
      ...base,
      columns: [{ id: 'customer', cell: { kind: 'link', ...cell } }],
      data: rows,
    });

    it('accepts only link templates that cannot leave http, https and mailto', () => {
      const template = (hrefTemplate: string) => rejection(grid(link({ hrefTemplate })));
      const refused = `unsafe-url ${at('columns[0].cell.hrefTemplate')}`;
      for (const [text, expected] of [
        ['https://shop.example/orders/{id}', ''],
        ['http://shop.example/?q={customer}&s={status}', ''],
        ['mailto:{customer}@shop.example', ''],
        ['/orders/{id}', ''],
        ['./{id}', ''],
        ['../orders/{id}#top', ''],
        ['?order={id}', ''],
        ['#{id}', ''],
        ['{site}', refused],
        ['{scheme}://shop.example/{id}', refused],
        ['{scheme}:{id}', refused],
        ['javascript:alert({id})', refused],
        ['JAVASCRIPT:alert({id})', refused],
        [' javascript:alert(1)', refused],
        ['java\tscript:alert(1)', refused],
        ['data:text/html,<script>alert({id})</script>', refused],
        ['vbscript:x', refused],
        ['//evil.example/{id}', refused],
        ['orders/{id}', refused],
        ['ftp://files.example/{id}', refused],
        ['https://shop.example/{a.__proto__.b}', refused],
        ['https://shop.example/{constructor}', refused],
        ['https://shop.example/{id', refused],
        ['https://{host}/x', ''],
      ] as Array<[string, string]>) {
        expect(template(text), text).to.equal(expected);
      }
    });

    it('checks the addresses a link column reads from the rows', () => {
      const rows = (site: unknown) => [{ id: 'o-1', customer: 'Acme', site }];
      const field = (site: unknown) => rejection(grid(link({ hrefField: 'site' }, rows(site))));
      const refused = `unsafe-url ${at('data[0].site')}`;
      for (const [site, expected] of [
        ['https://acme.example/', ''],
        ['mailto:orders@acme.example', ''],
        ['/orders/1', ''],
        ['orders/1', ''],
        ['', ''],
        [null, ''],
        [7, ''],
        ['javascript:alert(1)', refused],
        ['JaVaScRiPt:alert(1)', refused],
        ['\tjavascript:alert(1)', refused],
        ['java\nscript:alert(1)', refused],
        ['data:text/html,<script>alert(1)</script>', refused],
        ['blob:https://acme.example/1', refused],
        ['file:///etc/passwd', refused],
        ['tel:+4712345678', refused],
      ] as Array<[unknown, string]>) {
        expect(field(site), String(site)).to.equal(expected);
      }
      // Without `hrefField` the address is the cell's own value.
      expect(rejection(grid(link({}, [{ id: 'o-1', customer: 'javascript:alert(1)' }])))).to.equal(
        `unsafe-url ${at('data[0].customer')}`,
      );
      // Columnar rows and pinned rows are rows too.
      expect(
        rejection(
          grid({
            ...link({ hrefField: 'site' }),
            data: {
              rowCount: 1,
              columns: { id: ['o-1'], customer: ['Acme'], site: ['javascript:1'] },
            },
          }),
        ),
      ).to.equal(`unsafe-url ${at('data.columns.site[0]')}`);
      expect(
        rejection(
          grid({
            ...link({ hrefField: 'site' }, rows('https://acme.example/')),
            pinnedRows: { bottom: [{ id: 'p', customer: 'Total', site: 'javascript:alert(1)' }] },
          }),
        ),
      ).to.equal(`unsafe-url ${at('pinnedRows.bottom[0].site')}`);
    });

    it('lets an image column read only data:image URLs carried by the document', () => {
      const image = (
        cell: Record<string, unknown>,
        rows: unknown[],
        more: Record<string, unknown> = {},
      ) =>
        rejection(
          grid({
            ...base,
            columns: [
              { id: 'customer' },
              { id: 'logo', cell: { kind: 'image', ...cell }, ...more },
            ],
            data: rows,
          }),
        );
      const row = (logo: unknown, extra: Record<string, unknown> = {}) => [
        { id: 'o-1', customer: 'Acme', logo, ...extra },
      ];
      const refused = `unsafe-url ${at('data[0].logo')}`;
      for (const [logo, expected] of [
        [PIXEL, ''],
        ['', ''],
        [null, ''],
        ['https://tracker.example/pixel.gif?reader=1', refused],
        ['//tracker.example/pixel.gif', refused],
        ['/logo.png', refused],
        ['logo.png', refused],
        ['data:image/svg+xml;base64,PHN2Zy8+', refused],
        ['data:image/png,notbase64', refused],
        ['data:text/html;base64,PHNjcmlwdD4=', refused],
        [`${PIXEL} https://tracker.example/x`, refused],
        ['blob:https://x.example/1', refused],
      ] as Array<[unknown, string]>) {
        expect(image({}, row(logo)), String(logo)).to.equal(expected);
      }
      expect(image({ srcField: 'pic' }, row('n/a', { pic: 'https://t.example/1.png' }))).to.equal(
        `unsafe-url ${at('data[0].pic')}`,
      );
      expect(image({ srcField: 'pic' }, row('n/a', { pic: PIXEL }))).to.equal('');
      // An address the document does not carry: built by a formula, or typed by a user.
      expect(
        image({}, row(''), { type: 'text', formula: 'CONCAT("https://t.example/", [customer])' }),
      ).to.equal(`unsafe-url ${at('columns[1].formula')}`);
      expect(image({}, row(PIXEL), { editable: true })).to.equal(
        `unsafe-url ${at('columns[1].cell')}`,
      );
      expect(
        rejection(
          grid({
            ...base,
            columns: [
              { id: 'pic', editable: true },
              { id: 'logo', cell: { kind: 'image', srcField: 'pic' } },
            ],
            data: [{ id: 'o-1', pic: PIXEL }],
          }),
        ),
      ).to.equal(`unsafe-url ${at('columns[1].cell')}`);
      expect(
        rejection(
          grid({
            ...base,
            columns: [{ id: 'logo', cell: { kind: 'image' } }],
            data: [{ id: 'o-1', logo: PIXEL }],
            pinnedRows: { top: [{ id: 'p', logo: 'https://t.example/top.png' }] },
          }),
        ),
      ).to.equal(`unsafe-url ${at('pinnedRows.top[0].logo')}`);
      // The view names pinned rows by id only, so it cannot carry an address.
      expect(
        rejection(
          grid({
            ...base,
            columns: [{ id: 'logo', cell: { kind: 'image' } }],
            data: [{ id: 'o-1', logo: PIXEL }],
            view: { pinnedRows: { bottom: [{ id: 'p', logo: 'https://t.example/view.png' }] } },
          }),
        ),
      ).to.equal(`invalid-property ${at('view.pinnedRows.bottom[0]')}`);
    });

    it('renders links and images without a request the document did not carry', async () => {
      const { element } = await render(
        grid({
          ...base,
          columns: [
            { id: 'customer', cell: { kind: 'link', hrefField: 'site', target: '_blank' } },
            {
              id: 'id',
              cell: { kind: 'link', hrefTemplate: 'https://shop.example/orders/{id}?c={customer}' },
            },
            { id: 'logo', cell: { kind: 'image', altField: 'customer', size: 24 } },
          ],
          data: [
            { id: 'o-1', customer: 'A & B/C', site: 'https://acme.example/', logo: PIXEL },
            { id: 'o-2', customer: 'Borealis', site: 'mailto:b@borealis.example', logo: '' },
          ],
        }),
      );
      const first = cellOf(element, 0, 'customer').querySelector('a') as HTMLAnchorElement;
      expect(first.getAttribute('href')).to.equal('https://acme.example/');
      expect(first.rel).to.contain('noopener');
      expect(first.target).to.equal('_blank');
      const templated = cellOf(element, 0, 'id').querySelector('a') as HTMLAnchorElement;
      expect(templated.getAttribute('href')).to.equal(
        'https://shop.example/orders/o-1?c=A%20%26%20B%2FC',
      );
      const images = [...shadow(element).querySelectorAll('img')];
      expect(images.length).to.be.greaterThan(0);
      for (const img of images)
        expect(img.getAttribute('src')).to.match(/^data:image\/png;base64,/);
      expect(shadow(element).querySelectorAll('script, iframe, object, embed').length).to.equal(0);
    });
  });

  describe('rendering and actions', () => {
    it('opens the document menu and reports a custom item as an action', async () => {
      const actions: AgentUiAction[] = [];
      const { element } = await render(
        grid(
          {
            ...base,
            contextMenu: {
              items: [
                'copy',
                'separator',
                { id: 'open-order', label: 'Open order', icon: 'open' },
                { label: 'More', items: ['exportCsv', { id: 'flag-order', label: 'Flag order' }] },
              ],
            },
          },
          { actions: { 'ae-grid-context-menu-action': 'menu-item-chosen' } },
        ),
        actions,
      );
      expect(element.openContextMenu(1, 'customer')).to.equal(true);
      await element.whenIdle();
      const items = menuItems(element);
      expect(items.map((entry) => entry.text)).to.include.members(['Open order', 'More']);
      items.find((entry) => entry.text === 'Open order')?.item.click();
      await element.whenIdle();
      expect(actions).to.have.length(1);
      expect(actions[0].actionId).to.equal('menu-item-chosen');
      expect(actions[0].detail).to.include({
        id: 'open-order',
        builtIn: false,
        rowId: 'o-2',
        columnId: 'customer',
      });
      expect(JSON.parse(JSON.stringify(actions[0].detail))).to.deep.equal(actions[0].detail);
      await expect(element).to.be.accessible();
    });

    it("guards what the grid's own menu copies, headers and calculated text included", async () => {
      const written: string[] = [];
      const clipboard = navigator.clipboard as unknown as Record<string, unknown>;
      clipboard.writeText = async (text: string) => {
        written.push(text);
      };
      clipboard.write = async (items: ClipboardItem[]) => {
        for (const item of items) written.push(await (await item.getType('text/plain')).text());
      };
      try {
        // No `contextMenu`: the grid's own menu, as a document gets it by default.
        const { element } = await render(
          grid({
            ...base,
            cellSelection: 'range',
            columns: [
              { id: 'customer', header: '=Customer' },
              { id: 'made', header: '@made', type: 'text', formula: 'CONCAT("=1+", [amount])' },
              { id: 'amount', type: 'number' },
            ],
            data: [{ id: 'o-1', customer: '+cmd', amount: 5 }],
          }),
        );
        element.focusCell(0, 'customer');
        element.ranges = [{ startRow: 0, endRow: 0, startColumn: 'customer', endColumn: 'made' }];
        await element.whenIdle();
        expect(element.openContextMenu(0, 'customer')).to.equal(true);
        await element.whenIdle();
        const item = menuItems(element).find((entry) => /^copy with headers/i.test(entry.text));
        expect(
          item,
          menuItems(element)
            .map((entry) => entry.text)
            .join(),
        ).to.not.equal(undefined);
        item?.item.click();
        await element.whenIdle();
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(written.length).to.be.greaterThan(0);
        const fields = written[0].split(/\r?\n/).flatMap((line) => line.split('\t'));
        expect(fields).to.have.length(4);
        for (const field of fields) expect(field, field).to.match(/^"?'[=+@]/);
      } finally {
        delete clipboard.writeText;
        delete clipboard.write;
      }
    });

    it('never copies a label a spreadsheet would run: a choice or a button', async () => {
      const { element } = await render(
        grid({
          ...base,
          cellSelection: 'range',
          columns: [
            {
              id: 'status',
              editable: true,
              editor: {
                kind: 'richSelect',
                options: [
                  { value: 'open', label: '=Open' },
                  { value: 'blocked', label: '+Blocked' },
                  { value: 'closed', label: '@Closed' },
                ],
              },
            },
            { id: 'go', cell: { kind: 'button', label: '=HYPERLINK("https://x.example")' } },
            { id: 'badge', cell: { kind: 'badge' } },
          ],
          data: data.map((row) => ({ ...row, go: '-1+1', badge: '=A1' })),
        }),
      );
      const fields = (await copied(element, 'status', 'badge'))
        .split(/\r?\n/)
        .flatMap((line) => line.split('\t'));
      expect(fields).to.have.length(9);
      for (const field of fields) expect(field, field).to.not.match(/^"?\s*[=+\-@]/);
    });

    it("guards a cut and a CSV export started from the grid's own menu", async () => {
      const written: string[] = [];
      const blobs: Blob[] = [];
      const clipboard = navigator.clipboard as unknown as Record<string, unknown>;
      clipboard.writeText = async (text: string) => {
        written.push(text);
      };
      clipboard.write = async (items: ClipboardItem[]) => {
        for (const item of items) written.push(await (await item.getType('text/plain')).text());
      };
      const createObjectURL = URL.createObjectURL;
      URL.createObjectURL = (blob: Blob | MediaSource) => {
        if (blob instanceof Blob) blobs.push(blob);
        return 'about:blank#export';
      };
      const stopDownload = (event: Event) => {
        if ((event.target as HTMLElement | null)?.localName === 'a') event.preventDefault();
      };
      document.addEventListener('click', stopDownload, true);
      try {
        const { element } = await render(
          grid({
            ...base,
            cellSelection: 'range',
            editMode: 'apply',
            columns: [
              { id: 'customer', header: '=Customer', editable: true },
              { id: 'made', type: 'text', formula: 'CONCAT("=1+", [amount])' },
              { id: 'amount', type: 'number' },
            ],
            data: [{ id: 'o-1', customer: '+cmd', amount: 5 }],
          }),
        );
        const choose = async (label: RegExp) => {
          element.focusCell(0, 'customer');
          element.ranges = [{ startRow: 0, endRow: 0, startColumn: 'customer', endColumn: 'made' }];
          await element.whenIdle();
          expect(element.openContextMenu(0, 'customer')).to.equal(true);
          await element.whenIdle();
          const all = menuItems(element);
          const entry = all.find((candidate) => label.test(candidate.text));
          expect(entry, all.map((candidate) => candidate.text).join()).to.not.equal(undefined);
          entry?.item.click();
          await element.whenIdle();
          await new Promise((resolve) => setTimeout(resolve, 50));
        };
        await choose(/^export/i);
        const csvItem = menuItems(element).find((candidate) => /csv/i.test(candidate.text));
        expect(
          csvItem,
          menuItems(element)
            .map((candidate) => candidate.text)
            .join(),
        ).to.not.equal(undefined);
        csvItem?.item.click();
        await element.whenIdle();
        await new Promise((resolve) => setTimeout(resolve, 100));
        expect(blobs.length).to.be.greaterThan(0);
        const csv = await blobs[0].text();
        const cells = csv
          .replace(/^\uFEFF/, '')
          .split(/\r?\n/)
          .filter(Boolean)
          .flatMap((line) => line.split(','));
        expect(cells.length).to.be.greaterThan(3);
        for (const cell of cells) expect(cell, csv).to.not.match(/^"?\s*[=+@]/);

        await choose(/^cut/i);
        expect(written.length).to.be.greaterThan(0);
        for (const field of written[0].split('\t')) expect(field, field).to.match(/^"?'[=+]/);
      } finally {
        delete clipboard.writeText;
        delete clipboard.write;
        URL.createObjectURL = createObjectURL;
        document.removeEventListener('click', stopDownload, true);
      }
    });

    it('reports a cell button and draws the other renderers', async () => {
      const actions: AgentUiAction[] = [];
      const { element } = await render(
        grid(
          {
            ...base,
            columns: [
              { id: 'customer' },
              {
                id: 'status',
                cell: { kind: 'badge', toneMap: { open: 'info', blocked: 'negative' } },
              },
              { id: 'done', type: 'number', cell: { kind: 'progress', min: 0, max: 100 } },
              { id: 'trend', cell: { kind: 'sparkline', variant: 'bar' } },
              { id: 'qty', type: 'number', cell: { kind: 'rating', max: 10 } },
              { id: 'open', cell: { kind: 'button', label: '=Open', action: 'open-order' } },
            ],
            data: data.map((row, index) => ({ ...row, done: 40 * index, trend: '3,5,4,8' })),
          },
          { actions: { 'ae-grid-cell-action': 'button-pressed' } },
        ),
        actions,
      );
      expect(shadow(element).querySelectorAll('[part~="cell-progress-bar"]').length).to.equal(3);
      expect(cellOf(element, 0, 'trend').querySelector('svg')).to.not.equal(null);
      const button = cellOf(element, 2, 'open').querySelector('button') as HTMLButtonElement;
      expect(button.textContent).to.contain('=Open');
      button.click();
      await element.whenIdle();
      expect(actions.map((action) => [action.actionId, action.detail])).to.deep.equal([
        ['button-pressed', { rowId: 'o-3', columnId: 'open', action: 'open-order' }],
      ]);
      await expect(element).to.be.accessible();
    });

    it('filters with an advanced filter and a row filter, and opens the side bar', async () => {
      const { element } = await render(
        grid({
          ...base,
          advancedFilterBar: true,
          advancedFilter: {
            op: 'and',
            conditions: [
              { column: 'amount', kind: 'number', op: 'gt', value: 500 },
              { op: 'not', conditions: [{ column: 'customer', op: 'equals', value: 'Cobalt' }] },
            ],
          },
          sideBar: { panels: ['columns', 'filters'], open: 'columns', position: 'start' },
        }),
      );
      expect(rowIdsOf(element)).to.deep.equal(['o-1', 'o-2']);
      expect(element.getView().advancedFilter).to.deep.include({ op: 'and' });
      expect(shadow(element).querySelector('[part~="side-bar"]')).to.not.equal(null);

      const second = await render(
        grid({ ...base, rowFilter: { ids: ['o-1', 'o-3', 'constructor', '__proto__'] } }),
      );
      expect(rowIdsOf(second.element)).to.deep.equal(['o-1', 'o-3']);
      const third = await render(grid({ ...base, rowFilter: { ids: ['o-1'], mode: 'exclude' } }));
      expect(rowIdsOf(third.element)).to.deep.equal(['o-2', 'o-3']);
      const fourth = await render(
        grid({ ...base, view: { sideBar: { open: 'filters' } }, sideBar: true }),
      );
      expect(fourth.element.getView().sideBar).to.deep.equal({ open: 'filters' });
    });

    it('keeps the rows with the largest and the smallest values for "top" and "bottom"', async () => {
      const top = await render(
        grid({ ...base, filters: { amount: { kind: 'number', op: 'top', value: 2 } } }),
      );
      expect(rowIdsOf(top.element)).to.deep.equal(['o-1', 'o-3']);
      const bottom = await render(
        grid({
          ...base,
          view: { filters: { amount: { kind: 'number', op: 'bottom', value: 1 } } },
        }),
      );
      expect(rowIdsOf(bottom.element)).to.deep.equal(['o-2']);
    });

    it('shows notes, also on rows with odd ids, and reports a find as an action', async () => {
      const actions: AgentUiAction[] = [];
      const { element } = await render(
        grid(
          {
            ...base,
            data: [...data, { id: 'constructor', customer: 'Odd', status: 'open', amount: 1 }],
            notes: [
              {
                rowId: 'o-2',
                columnId: 'amount',
                text: 'Checked against the invoice',
                author: 'Dana',
              },
              { rowId: 'constructor', columnId: 'customer', text: 'An ordinary row' },
              { rowId: '__proto__', columnId: 'customer', text: 'No such row' },
            ],
            find: { query: 'acme', columns: ['customer'] },
          },
          { actions: { 'ae-grid-find': 'searched', 'ae-grid-note-change': 'note-changed' } },
        ),
        actions,
      );
      expect(element.notes).to.have.length(3);
      expect(element.showNote(1, 'amount')).to.equal(true);
      await element.whenIdle();
      expect(shadow(element).textContent).to.contain('Checked against the invoice');
      expect(element.showNote(3, 'customer')).to.equal(true);
      element.closeNote();
      const found = actions.filter((action) => action.actionId === 'searched').at(-1);
      expect(found?.detail).to.include({ query: 'acme', matchCount: 1 });
      expect(
        rejection(grid({ ...base, notes: [{ rowId: 'o-1', columnId: 'nope', text: 'x' }] })),
      ).to.equal(`unknown-reference ${at('notes[0].columnId')}`);
      expect(
        rejection(grid({ ...base, notes: [{ rowId: { id: 1 }, columnId: 'amount', text: 'x' }] })),
      ).to.equal(`invalid-property ${at('notes[0].rowId')}`);
      expect(
        rejection(
          grid({
            ...base,
            notes: [{ rowId: 'o-1', columnId: 'amount', text: 'x', html: '<b>x</b>' }],
          }),
        ),
      ).to.equal(`unknown-property ${at('notes[0].html')}`);
    });

    it('stages edits and commits them from the cell menu as one action', async () => {
      const actions: AgentUiAction[] = [];
      const { element } = await render(
        grid(
          {
            ...base,
            editMode: 'apply',
            editBatch: true,
            columns: [
              { id: 'id' },
              {
                id: 'qty',
                type: 'number',
                editable: true,
                editor: { kind: 'number', min: 0, spinner: true },
              },
            ],
            contextMenu: { items: ['editCell', 'commitEdits', 'discardEdits'] },
          },
          {
            actions: {
              'ae-grid-edits-commit': 'orders-saved',
              'ae-grid-pending-change': 'pending',
            },
          },
        ),
        actions,
      );
      expect(element.startEditing(0, 'qty')).to.equal(true);
      const input = shadow(element).querySelector('[part~="editor-input"]') as HTMLInputElement;
      input.value = '9';
      input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      input.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          bubbles: true,
          composed: true,
          cancelable: true,
        }),
      );
      await element.whenIdle();
      expect(element.pendingCount).to.equal(1);
      expect(element.openContextMenu(0, 'qty')).to.equal(true);
      await element.whenIdle();
      const commit = menuItems(element).find((entry) => /commit|save|apply/i.test(entry.text));
      expect(
        commit,
        menuItems(element)
          .map((entry) => entry.text)
          .join(),
      ).to.not.equal(undefined);
      commit?.item.click();
      await element.whenIdle();
      const saved = actions.find((action) => action.actionId === 'orders-saved');
      expect(saved?.detail).to.deep.equal({
        edits: [{ rowId: 'o-1', columnId: 'qty', oldValue: 3, value: 9 }],
        count: 1,
      });
      expect(element.pendingCount).to.equal(0);
      expect(actions.some((action) => action.actionId === 'pending')).to.equal(true);
    });

    it('offers the choices of a rich select and of a dependent list', async () => {
      const { element } = await render(
        grid({
          ...base,
          editMode: 'apply',
          columns: [
            { id: 'customer' },
            {
              id: 'status',
              editable: true,
              editor: {
                kind: 'richSelect',
                options: [
                  {
                    value: 'open',
                    label: '=Open',
                    description: 'Waiting',
                    group: 'Active',
                    tone: 'info',
                  },
                  { value: 'closed', label: 'Closed', group: 'Done' },
                ],
              },
            },
            {
              id: 'contact',
              editable: true,
              editor: {
                kind: 'select',
                optionsFrom: {
                  field: 'customer',
                  map: { Acme: ['Ada', 'Alan'], Borealis: ['Grace'] },
                },
              },
            },
          ],
          data: [...data, { id: 'o-4', customer: 'constructor', status: 'open' }],
        }),
      );
      expect(element.startEditing(0, 'status')).to.equal(true);
      await element.whenIdle();
      (shadow(element).activeElement ?? element).dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'ArrowDown',
          altKey: true,
          bubbles: true,
          composed: true,
          cancelable: true,
        }),
      );
      await element.whenIdle();
      const options = [...shadow(element).querySelectorAll('[role="option"]')].map((option) =>
        (option.textContent ?? '').trim(),
      );
      expect(options.join('|')).to.contain('=Open');
      element.stopEditing(true);
      // A row whose value is the name of something every object has finds no list.
      expect(element.startEditing(3, 'contact')).to.equal(true);
      await element.whenIdle();
      const choices = [...shadow(element).querySelectorAll('[part~="editor"] option')].map(
        (option) => option.textContent,
      );
      expect(choices.filter(Boolean)).to.deep.equal([]);
      element.stopEditing(true);
    });
  });

  describe('the last resort', () => {
    it('turns an element that throws on a property into an issue and leaves the container alone', () => {
      const kept = document.createElement('p');
      surface.append(kept);
      const proto = (customElements.get('ae-grid') as CustomElementConstructor).prototype as object;
      const original = Object.getOwnPropertyDescriptor(proto, 'rowHeight') as PropertyDescriptor;
      Object.defineProperty(proto, 'rowHeight', {
        configurable: true,
        get: original.get,
        set() {
          throw new RangeError('not today');
        },
      });
      try {
        let thrown: unknown;
        try {
          renderAgentUi(surface, grid({ ...base, rowHeight: 40 }));
        } catch (error) {
          thrown = error;
        }
        expect(thrown).to.be.instanceOf(AgentUiValidationError);
        expect((thrown as AgentUiValidationError).issues).to.deep.equal([
          {
            path: '$.root.props.rowHeight',
            code: 'invalid-property',
            message: 'The element could not be rendered: not today',
          },
        ]);
        expect([...surface.children]).to.deep.equal([kept]);
      } finally {
        Object.defineProperty(proto, 'rowHeight', original);
      }
      renderAgentUi(surface, grid({ ...base, rowHeight: 40 }));
      expect(surface.firstElementChild?.localName).to.equal('ae-grid');
    });
  });
});
