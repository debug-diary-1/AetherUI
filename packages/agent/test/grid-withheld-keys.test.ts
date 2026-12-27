import { expect } from '@open-wc/testing';
import { componentCatalog, validateAgentUi } from '../src/index';
import type { AgentUiValueSchema } from '../src/index';
import { checkValueAgainstSchema } from '../src/value-schema';
import type { AgentUiValidationIssue } from '../src/index';

/**
 * Names the grid's contract explains for the whole element: options of the export methods,
 * methods that register components, names of an earlier draft, and properties only the page
 * sets. A document may write one anywhere, so every object of a grid document that does not
 * know such a key refuses it with the reason, not as a bare unknown key.
 */
type Reasons = { readonly [name: string]: string };
const grid = componentCatalog.find((component) => component.tagName === 'ae-grid') as unknown as {
  properties: readonly { name: string; schema?: AgentUiValueSchema }[];
  hostOnly?: Reasons;
  notProperties?: Reasons;
};
const withheld: Reasons = { ...grid.hostOnly, ...grid.notProperties };

/** Every object schema that lists its keys, with where it is in the contract. */
function closedObjects(
  schema: unknown,
  where: string,
  found: [string, AgentUiValueSchema][] = [],
): [string, AgentUiValueSchema][] {
  if (Array.isArray(schema)) {
    schema.forEach((entry, index) => closedObjects(entry, `${where}[${index}]`, found));
  } else if (schema !== null && typeof schema === 'object') {
    const entry = schema as Record<string, unknown>;
    if (entry.additionalProperties === false && typeof entry.properties === 'object')
      found.push([where, entry as AgentUiValueSchema]);
    for (const [key, value] of Object.entries(entry)) {
      if (key.startsWith('x-') || key === 'enum' || key === 'required') continue;
      closedObjects(value, `${where}.${key}`, found);
    }
  }
  return found;
}

const base = {
  ariaLabel: 'Orders',
  rowId: 'id',
  columns: [{ id: 'id' }, { id: 'region' }, { id: 'amount', type: 'number' }],
  data: [{ id: 'o-1', region: 'North', amount: 1200 }],
};
const issuesOf = (props: Record<string, unknown>): AgentUiValidationIssue[] => {
  const result = validateAgentUi({
    version: '1',
    root: { component: 'ae-grid', props: { ...base, ...props } },
  });
  return result.ok ? [] : [...result.issues];
};

describe('@aetherui-kit/agent with <ae-grid>: withheld keys inside a property', () => {
  it('has reasons to give', () => {
    expect(Object.keys(withheld)).to.include.members([
      'font',
      'boldFont',
      'maxPages',
      'tagged',
      'signal',
      'downloadFileName',
      'page',
      'pageSize',
      'pageInfo',
      'registerCellRenderer',
      'remote',
      'messages',
      'headerCell',
      'filterPanel',
      'asyncOptions',
      'remoteCache',
      'xKey',
      'yKey',
      'xAxis',
    ]);
  });

  it('gives the reason in every object of the contract that does not know the key', () => {
    let objects = 0;
    let checks = 0;
    for (const property of grid.properties) {
      if (!property.schema) continue;
      for (const [where, schema] of closedObjects(property.schema, property.name)) {
        objects += 1;
        const known = schema.properties as Record<string, unknown>;
        for (const [name, reason] of Object.entries(withheld)) {
          if (Object.hasOwn(known, name)) continue;
          const issues: AgentUiValidationIssue[] = [];
          checkValueAgainstSchema(
            { [name]: 1 },
            schema,
            '$',
            issues,
            undefined,
            50,
            undefined,
            withheld,
          );
          const issue = issues.find((entry) => entry.path === `$.${name}`);
          expect(issue?.code, `${where}: ${name}`).to.equal('unknown-property');
          // The object's own reason for the key, where it has one, or else the element's.
          const own = (schema['x-refusedKeys'] as Reasons | undefined)?.[name];
          expect(issue?.message, `${where}: ${name}`).to.equal(
            `The key "${name}" cannot be set by a document. ${own ?? reason}`,
          );
          checks += 1;
        }
      }
    }
    // Every closed object of the grid's properties, and every name in each.
    expect(objects).to.be.above(150);
    expect(checks).to.be.above(objects * 20);
  });

  it('refuses an export option written into pagination with the reason of the option', () => {
    const [issue, ...rest] = issuesOf({ pagination: { pageSize: 25, maxPages: 12 } });
    expect(rest).to.deep.equal([]);
    expect(issue.code).to.equal('unknown-property');
    expect(issue.path).to.equal('$.root.props.pagination.maxPages');
    expect(issue.message).to.equal(
      `The key "maxPages" cannot be set by a document. ${grid.notProperties?.maxPages}`,
    );
    expect(issue.message).to.contain('An option of `exportPdf()`');
    // The same words as for the option written as a property of the grid.
    const top = issuesOf({ maxPages: 12 })[0];
    expect(top.message).to.contain(grid.notProperties?.maxPages);
  });

  const placements: [string, Record<string, unknown>, string, string][] = [
    ['pagination', { pagination: { font: 'AAEAAAALAIAAAwAw' } }, 'pagination.font', 'exportPdf'],
    ['pagination', { pagination: { tagged: true } }, 'pagination.tagged', 'exportPdf'],
    [
      'pagination',
      { pagination: { downloadFileName: 'orders.pdf' } },
      'pagination.downloadFileName',
      'export methods',
    ],
    ['the view', { view: { boldFont: 'AAEAAAALAIAAAwAw' } }, 'view.boldFont', 'exportPdf'],
    [
      'the page of a view',
      { pagination: true, view: { pagination: { page: 1, maxPages: 3 } } },
      'view.pagination.maxPages',
      'exportPdf',
    ],
    [
      'copy options',
      { clipboardOptions: { signal: 'stop' } },
      'clipboardOptions.signal',
      'AbortSignal',
    ],
    ['a column', { columns: [{ id: 'id', maxPages: 2 }] }, 'columns[0].maxPages', 'exportPdf'],
    [
      'a column format',
      { columns: [{ id: 'amount', type: 'number', format: { kind: 'number', font: 'x' } }] },
      'columns[0].format.font',
      'exportPdf',
    ],
    [
      'a chart',
      { charts: [{ id: 'c', series: ['amount'], tagged: true }] },
      'charts[0].tagged',
      'exportPdf',
    ],
    [
      'a menu item',
      { contextMenu: { items: [{ id: 'pdf', label: 'PDF', maxPages: 10 }] } },
      'contextMenu.items[0].maxPages',
      'exportPdf',
    ],
    [
      'a detail',
      { detail: { template: 'keyValue', fields: ['region'], downloadFileName: 'x' } },
      'detail.downloadFileName',
      'export methods',
    ],
    [
      'the side bar',
      { sideBar: { open: 'columns', registerToolPanel: 'mine' } },
      'sideBar.registerToolPanel',
      'registered by code in the page',
    ],
    ['pagination', { pagination: { remote: true } }, 'pagination.remote', 'code in the page'],
    [
      'a chart',
      { charts: [{ id: 'c', series: ['amount'], pageSize: 10 }] },
      'charts[0].pageSize',
      'pagination: { page, pageSize }',
    ],
    [
      'a column',
      { columns: [{ id: 'trend', xKey: 'day', yKey: 'value' }] },
      'columns[0].xKey',
      'sparkline',
    ],
    [
      'a cell of another kind',
      { columns: [{ id: 'region', cell: { kind: 'badge', xAxis: 'time' } }] },
      'columns[0].cell.xAxis',
      'points with an x',
    ],
    [
      'a column group',
      { columnGroups: [{ id: 'g', children: ['region'], headerCell: 'mine' }] },
      'columnGroups[0].headerCell',
      'code in the page registered',
    ],
  ];
  // One of several objects is chosen without a key that names it: the reason is still given.
  placements.push(
    [
      'a condition of the advanced filter',
      {
        advancedFilter: {
          op: 'and',
          conditions: [{ column: 'amount', kind: 'number', op: 'gt', value: 5, maxPages: 3 }],
        },
      },
      'advancedFilter.conditions[0].maxPages',
      'exportPdf',
    ],
    [
      'the condition of a conditional format',
      {
        columns: [
          { id: 'id' },
          {
            id: 'amount',
            type: 'number',
            conditional: [
              { when: { op: 'gt', value: 5, font: 'AAEAAAALAIAAAwAw' }, tone: 'positive' },
            ],
          },
        ],
      },
      'columns[1].conditional[0].when.font',
      'exportPdf',
    ],
  );
  placements.push(
    [
      'a chart',
      { charts: [{ id: 'c', series: ['amount'], xKey: 'region' }] },
      'charts[0].xKey',
      'A key of a sparkline cell',
    ],
    [
      'a column',
      { columns: [{ id: 'region', asyncOptions: true }] },
      'columns[0].asyncOptions',
      'A key of the editor of a column',
    ],
    [
      'an editor',
      {
        columns: [{ id: 'region', editable: true, editor: { kind: 'text', filterPanel: 'mine' } }],
      },
      'columns[0].editor.filterPanel',
      'A key of a column.',
    ],
    ['the view', { view: { remoteCache: 20 } }, 'view.remoteCache', 'A key of `detail`'],
    [
      'a filter',
      { filters: { region: { kind: 'text', op: 'contains', value: 'N', headerCell: 'mine' } } },
      'filters.region.headerCell',
      'A key of a column and of a column group',
    ],
  );
  for (const [what, props, path, words] of placements) {
    it(`gives the reason for ${path.split('.').at(-1)} in ${what}`, () => {
      const issue = issuesOf(props).find((entry) => entry.path === `$.root.props.${path}`);
      expect(issue?.code).to.equal('unknown-property');
      expect(issue?.message).to.match(/^The key "\w+" cannot be set by a document\. /);
      expect(issue?.message).to.contain(words);
    });
  }

  it('gives the same reasons for the names written as properties of the grid', () => {
    for (const name of [
      'headerCell',
      'filterPanel',
      'asyncOptions',
      'remoteCache',
      'xKey',
      'yKey',
      'xAxis',
    ]) {
      const [issue] = issuesOf({ [name]: 'mine' });
      expect(issue.code, name).to.equal('unknown-property');
      expect(issue.path, name).to.equal(`$.root.props.${name}`);
      expect(issue.message, name).to.contain(grid.notProperties?.[name]);
    }
  });

  it('keeps a key an object has, and a plain unknown key without a reason', () => {
    expect(issuesOf({ pagination: { page: 2, pageSize: 25 } })).to.deep.equal([]);
    const [issue] = issuesOf({ pagination: { pages: 4 } });
    expect(issue.message).to.equal('Unknown key "pages".');
  });
});
