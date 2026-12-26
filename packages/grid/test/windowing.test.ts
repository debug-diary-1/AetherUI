import { expect } from '@open-wc/testing';
import { columnar, mount, rows, scrollTo, texts, viewport, visibleRows } from './helpers';

describe('ae-grid windowing', () => {
  it('keeps the DOM bounded for one million rows and reaches the last row', async () => {
    const grid = await mount(columnar(1_000_000));
    expect(grid.rowCount).to.equal(1_000_000);
    expect(grid.getAttribute('aria-rowcount')).to.equal('1000001');
    expect(rows(grid).length).to.be.lessThan(40);
    expect(texts(rows(grid)[0])[0]).to.equal('0');

    const el = viewport(grid);
    await scrollTo(grid, el.scrollHeight);
    const visible = visibleRows(grid);
    expect(rows(grid).length).to.be.lessThan(40);
    expect(texts(visible[visible.length - 1])[0]).to.equal('999999');
    expect(visible[visible.length - 1].getAttribute('aria-rowindex')).to.equal('1000001');
  });
});
