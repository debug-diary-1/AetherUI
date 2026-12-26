import { expect, fixture, html } from '@open-wc/testing';
import { AeGrid, defineAeGrid } from '../src/index';
import * as api from '../src/index';
import { cell, headerCells, mount, root, rows, texts } from './helpers';

describe('ae-grid registration and properties', () => {
  it('registers once and exports only the documented names', () => {
    defineAeGrid();
    defineAeGrid();
    expect(customElements.get('ae-grid')).to.equal(AeGrid);
    expect(Object.keys(api).sort()).to.deep.equal(['AeGrid', 'defineAeGrid']);
  });

  it('has documented defaults', async () => {
    const grid = await mount({});
    expect(grid.rowHeight).to.equal(32);
    expect(grid.headerHeight).to.equal(36);
    expect(grid.selectionMode).to.equal('none');
    expect(grid.checkboxSelection).to.equal(false);
    expect(grid.loading).to.equal(false);
    expect(grid.quickFilter).to.equal('');
    expect(grid.sort).to.deep.equal([]);
    expect(grid.filters).to.deep.equal({});
    expect(grid.rowCount).to.equal(0);
    expect(grid.getAttribute('role')).to.equal('grid');
  });

  it('accepts columns and scalar settings as attributes', async () => {
    const grid = await fixture<AeGrid>(
      html`<ae-grid
        style="height:300px;width:600px"
        columns='[{"id":"name","header":"Name"},{"id":"age","type":"number"}]'
        row-height="40"
        header-height="50"
        row-id="name"
        selection-mode="multiple"
        checkbox-selection
        quick-filter="a"
        locale="de-DE"
        loading
      ></ae-grid>`,
    );
    grid.data = [
      { name: 'Ada', age: 36 },
      { name: 'Bob', age: 41 },
    ];
    await grid.whenIdle();
    expect(grid.rowHeight).to.equal(40);
    expect(grid.headerHeight).to.equal(50);
    expect(grid.rowId).to.equal('name');
    expect(grid.selectionMode).to.equal('multiple');
    expect(grid.checkboxSelection).to.equal(true);
    expect(grid.locale).to.equal('de-DE');
    expect(grid.loading).to.equal(true);
    expect(grid.getAttribute('aria-busy')).to.equal('true');
    expect(grid.rowCount).to.equal(1);
    expect(headerCells(grid).map((el) => el.textContent)).to.deep.equal(['', 'Name', 'age']);
    expect(rows(grid)[0].getBoundingClientRect().height).to.equal(40);
  });

  it('renders row objects, nested fields and columnar data as text', async () => {
    const grid = await mount({
      columns: [
        { id: 'name' },
        { id: 'city', field: 'address.city' },
        { id: 'html', header: '<b>x</b>' },
      ],
      data: [{ name: 'Ada', address: { city: 'Oslo' }, html: '<img src=x onerror=alert(1)>' }],
    });
    expect(texts(rows(grid)[0])).to.deep.equal(['Ada', 'Oslo', '<img src=x onerror=alert(1)>']);
    expect(root(grid).querySelector('img')).to.equal(null);
    expect(headerCells(grid)[2].textContent).to.equal('<b>x</b>');
    expect(root(grid).querySelector('b')).to.equal(null);

    grid.data = { columns: { name: ['Zed', 'Yan'], html: new Float32Array([1.5, 2]) } };
    await grid.whenIdle();
    expect(grid.rowCount).to.equal(2);
    expect(texts(rows(grid)[1])).to.deep.equal(['Yan', '', '2']);
  });

  it('formats values through Intl from data-only format descriptions', async () => {
    const grid = await mount({
      locale: 'en-US',
      columns: [
        { id: 'n', type: 'number', format: { kind: 'number', maximumFractionDigits: 2 } },
        { id: 'c', type: 'number', format: { kind: 'currency', currency: 'USD' } },
        { id: 'p', type: 'number', format: { kind: 'percent' } },
        { id: 'd', type: 'date', format: { kind: 'date', dateStyle: 'medium', timeZone: 'UTC' } },
        { id: 'b', type: 'boolean', format: { kind: 'boolean', trueText: 'Yes', falseText: 'No' } },
        { id: 'raw', type: 'number' },
      ],
      data: [{ n: 1234.5678, c: 9.5, p: 0.25, d: '2024-03-05T12:00:00Z', b: true, raw: 1234.5 }],
    });
    expect(texts(rows(grid)[0])).to.deep.equal([
      '1,234.57',
      '$9.50',
      '25%',
      'Mar 5, 2024',
      'Yes',
      '1234.5',
    ]);
    grid.locale = 'de-DE';
    await grid.whenIdle();
    expect(cell(grid, 0, 1)?.textContent).to.equal('1.234,57');
  });

  it('shows empty and loading states', async () => {
    const grid = await mount({ columns: [{ id: 'a' }] });
    expect(root(grid).querySelector('[part="empty"]')).to.not.equal(null);
    grid.loading = true;
    await grid.whenIdle();
    expect(root(grid).querySelector('[part="empty"]')).to.equal(null);
    expect(root(grid).querySelector('[part="loading"]')).to.not.equal(null);
    expect(grid.getAttribute('aria-busy')).to.equal('true');
    grid.loading = false;
    grid.data = [{ a: 1 }];
    await grid.whenIdle();
    expect(root(grid).querySelector('[part="empty"]')).to.equal(null);
    expect(grid.hasAttribute('aria-busy')).to.equal(false);
  });

  it('emits ae-grid-render when the rendered window changes', async () => {
    const grid = await mount({ columns: [{ id: 'a' }] });
    const events: unknown[] = [];
    grid.addEventListener('ae-grid-render', (event) => events.push((event as CustomEvent).detail));
    grid.data = [{ a: 1 }, { a: 2 }];
    await grid.whenIdle();
    expect(events).to.deep.equal([{ firstRow: 0, lastRow: 1, rowCount: 2 }]);
  });
});
