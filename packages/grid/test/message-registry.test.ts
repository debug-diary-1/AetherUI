/**
 * The message texts in pieces: the core alone carries its own texts, a feature's entry adds the
 * feature's, and an override that names a feature's key is taken up when the feature arrives.
 * This file imports the core first and a feature later, inside a test; the test runner gives
 * every file its own page.
 */
import { expect, fixture, html } from '@open-wc/testing';
import { AeGrid, defineAeGrid } from '../src/core';
import { MessageTable, defaultMsg } from '../src/internal/messages';
import { featureMessages } from '../src/messages/all-features';
import { coreMessages } from '../src/messages/core';

defineAeGrid();

describe('the grid messages in pieces', () => {
  let warnings: string[] = [];
  const realWarn = console.warn;
  beforeEach(() => {
    warnings = [];
    console.warn = (...args: unknown[]) => warnings.push(args.join(' '));
  });
  afterEach(() => {
    console.warn = realWarn;
  });

  it('gives the core its own texts and none of a feature', () => {
    expect(Object.keys(AeGrid.defaultMessages)).to.have.members(Object.keys(coreMessages));
    expect(AeGrid.defaultMessages.empty).to.equal('No rows to show');
    expect(AeGrid.defaultMessages).not.to.have.property('pagerLabel');
    expect(Object.isFrozen(AeGrid.defaultMessages)).to.equal(true);
  });

  it('names no key twice across the core and the features', () => {
    const shared = Object.keys(coreMessages).filter((key) => key in featureMessages);
    expect(shared).to.deep.equal([]);
  });

  it('renders a core grid without asking for a text that is not loaded', async () => {
    const grid = await fixture<AeGrid>(
      html`<ae-grid aria-label="Messages" style="width:400px;height:200px"></ae-grid>`,
    );
    Object.assign(grid, {
      columns: [{ id: 'id' }, { id: 'n', type: 'number' }],
      data: [
        { id: 'a', n: 1 },
        { id: 'b', n: 2 },
      ],
      rowId: 'id',
      selectionMode: 'multiple',
      sort: [{ column: 'n', direction: 'desc' }],
      quickFilter: 'a',
    });
    await grid.whenIdle();
    grid.data = [];
    await grid.whenIdle();
    expect(warnings.filter((text) => text.includes('not loaded'))).to.deep.equal([]);
  });

  it('reports a feature key in `messages` and takes it up when the feature arrives', async () => {
    const table = new MessageTable();
    table.set({ empty: 'Nothing', pagerLabel: 'Pages' });
    expect(table.get()).to.deep.equal({ empty: 'Nothing' });
    expect(warnings.join(' ')).to.include('pagerLabel');

    warnings = [];
    await import('../src/features/pagination');
    expect(AeGrid.defaultMessages).to.have.property('pagerLabel');
    expect(table.text('pagerLabel')).to.equal('Pages');
    expect(table.get()).to.deep.equal({ empty: 'Nothing', pagerLabel: 'Pages' });
    expect(warnings).to.deep.equal([]);
  });

  it('reads a full translation with a core grid, whatever the order of its keys', () => {
    const translation: Record<string, string> = {};
    for (const key of Object.keys(featureMessages)) translation[key] = `x ${key}`;
    for (const key of Object.keys(coreMessages)) translation[key] = `x ${key}`;
    delete translation.empty;
    translation.empty = 'Rien';
    const table = new MessageTable();
    table.set(translation);
    expect(table.text('empty')).to.equal('Rien');
    expect(warnings.join(' ')).not.to.include('too many');
  });

  it('keeps the values it was given, whatever the page does to its object later', async () => {
    const input: Record<string, string> = { empty: 'A', statusRows: 'Lines' };
    const table = new MessageTable();
    table.set(input);
    input.empty = 'B';
    delete input.statusRows;
    await import('../src/features/status-bar');
    expect(table.get()).to.deep.equal({ empty: 'A', statusRows: 'Lines' });
  });

  it('answers a pure helper with the key when the text is not loaded', () => {
    expect(defaultMsg('filledSkipped')).to.equal('filledSkipped');
    expect(defaultMsg('empty')).to.equal('No rows to show');
    expect(warnings.join(' ')).to.include('filledSkipped');
  });

  it('shows the key, and says why, for a text of a feature that is not loaded', () => {
    const table = new MessageTable();
    expect(table.text('formulaSyntax')).to.equal('formulaSyntax');
    expect(warnings.join(' ')).to.include('formulaSyntax');
    expect(warnings.join(' ')).to.include('not loaded');
  });
});
