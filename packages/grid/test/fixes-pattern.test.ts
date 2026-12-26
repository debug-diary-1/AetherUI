import { expect } from '@open-wc/testing';
import type { AeGrid } from '../src/index';
import { mount, press, root } from './helpers';

const control = (grid: AeGrid) =>
  root(grid).querySelector<HTMLInputElement>(
    '[part="editor"] [part="editor-input"]',
  ) as HTMLInputElement;
const message = (grid: AeGrid) =>
  (root(grid).querySelector('[part="editor-message"]') as HTMLElement | null)?.textContent ?? '';

/** Type into the editor of a cell and press Enter: 'ok', or the validation message. */
function commit(grid: AeGrid, columnId: string, text: string): string {
  if (!grid.startEditing(0, columnId)) return 'not editable';
  const el = control(grid);
  el.value = text;
  el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  press(grid, 'Enter');
  const result = root(grid).querySelector('[part="editor"]') ? message(grid) : 'ok';
  grid.stopEditing(true);
  return result;
}

async function mountPatterns(patterns: string[]) {
  const data = [Object.fromEntries(patterns.map((_, i) => [`p${i}`, '']))];
  const warnings: string[] = [];
  const original = console.warn;
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map(String).join(' '));
  };
  let grid: AeGrid;
  try {
    grid = await mount(
      {
        columns: patterns.map((pattern, i) => ({
          id: `p${i}`,
          width: 60,
          editable: true,
          editor: { pattern },
        })),
        data,
        editMode: 'apply',
      },
      { width: 1600, height: 200 },
    );
  } finally {
    console.warn = original;
  }
  return { grid, data, warnings };
}

describe('ae-grid fixes: the screen for editor.pattern', () => {
  it('refuses a quantified group that contains a quantifier, in every spelling', async () => {
    const evil = [
      // A brace quantifier the old screen read as the argument of an escape.
      '(\\u{1,})+$',
      '(\\p{1,})+$',
      '(\\P{0,30})*$',
      // Counts with more digits than the old screen parsed.
      '([a-z]{0,10000000})+$',
      '(\\d{1,99999999})*$',
      '(a{0,1234567}){2,}$',
      // The plain spellings, which were refused before and still are.
      '(\\w{1,})+$',
      '([a-z]{1,}){2,}$',
      '(a{2,3})*$',
      '(a+?)+$',
      '(a*)*$',
      '(a?)+$',
      '((a{1,2}))+$',
      '(?:a{1,})+$',
      '(?<n>a{1,})+$',
      // Backreferences and lookarounds.
      '(a)\\1{1,}$',
      '(?<n>a)\\k<n>+$',
      'a(?=a+)a+$',
      '(?=(a+)+b)a+$',
      '(?<=a+)b+$',
      '(?<!a+)b+$',
    ];
    const { grid, data, warnings } = await mountPatterns(evil);
    const started = performance.now();
    // 28 characters that match up to the end: exponential for a pattern that slipped through.
    const text = `${'a'.repeat(28)}!`;
    evil.forEach((pattern, i) => {
      expect(commit(grid, `p${i}`, text), pattern).to.equal('ok');
      // Ignored with a warning, so the editor validates without it.
      expect(data[0][`p${i}`], pattern).to.equal(text);
      expect(
        warnings.some((line) => line.includes(`"p${i}".editor.pattern`)),
        `warning for ${pattern}`,
      ).to.equal(true);
    });
    expect(performance.now() - started).to.be.lessThan(3000);
  });

  it('refuses patterns that only compile outside unicode mode', async () => {
    // Each of these means something else (or nothing) with the `u` flag.
    const loose = ['a{1,', '\\-\\d+', 'x{,3}', '\\u{zz}', '[a-\\d]'];
    const { grid, data, warnings } = await mountPatterns(loose);
    loose.forEach((pattern, i) => {
      expect(commit(grid, `p${i}`, 'anything at all'), pattern).to.equal('ok');
      expect(data[0][`p${i}`], pattern).to.equal('anything at all');
      expect(
        warnings.some((line) => line.includes(`"p${i}".editor.pattern`)),
        pattern,
      ).to.equal(true);
    });
  });

  it('keeps ordinary patterns working', async () => {
    const cases: Array<[pattern: string, good: string, bad: string]> = [
      ['[A-Z]{1,2}\\d[A-Z\\d]? ?\\d[A-Z]{2}', 'SW1A 1AA', 'SW1A-1AA'],
      ['\\d{5}(-\\d{4})?', '90210-1234', '9021'],
      ['[A-Z]{3}-\\d{4}-[A-Z0-9]{2}', 'SKU-0042-X9', 'sku-0042-x9'],
      ['\\S+@\\S+\\.\\S+', 'ada@example.org', 'ada.example.org'],
      ['^[A-Z]{2}\\d{6}$', 'AB123456', 'AB12345'],
      // A repeated group whose content has one fixed length is safe and stays accepted.
      ['^\\d{1,3}(,\\d{3})*$', '1,234,567', '1,23,4567'],
      ['\\p{Lu}\\p{Ll}+', 'Émile', 'émile'],
      ['(?<area>\\d{3})-(?<line>\\d{4})', '555-0100', '5550100'],
      ['\\u{1F600}|ok', 'ok', 'no'],
      ['[\\w.+-]+@[\\w-]+\\.[\\w.]+', 'a.b+c@d-e.org', 'a b@c.org'],
      // What the simple count refuses and the closer look at the characters keeps: a group
      // may repeat when its first character cannot belong to what came before, and a
      // lookahead at the start is read once.
      ['[a-z0-9]+(-[a-z0-9]+)*', 'a-b-c', 'a--b'],
      ['\\d{1,3}(\\.\\d{1,3}){3}', '10.0.0.1', '10.0.0'],
      ['[a-z]+(\\.[a-z]+)*@[a-z]+(\\.[a-z]+)+', 'ada.l@example.org', 'ada@example'],
      ['(?=.*\\d)(?=.*[a-z])(?=.*[A-Z]).{8,}', 'Abcdef12', 'abcdefgh'],
      ['(?=a+)a+$', 'aaa', 'aab'],
      ['(?!a+b)\\w+$', 'xyz', 'aab'],
    ];
    const { grid, data, warnings } = await mountPatterns(cases.map(([pattern]) => pattern));
    expect(warnings.filter((line) => line.includes('pattern'))).to.deep.equal([]);
    cases.forEach(([pattern, good, bad], i) => {
      expect(commit(grid, `p${i}`, bad), `${pattern} refuses ${bad}`).to.equal(
        'Does not match the required format',
      );
      expect(commit(grid, `p${i}`, good), `${pattern} accepts ${good}`).to.equal('ok');
      expect(data[0][`p${i}`]).to.equal(good);
    });
  });

  it('never runs a pattern on long input', async () => {
    const { grid, data } = await mountPatterns(['\\w+\\s?\\w+@\\w+', '[a-z]+\\d*[a-z]+']);
    const long = `${'a'.repeat(10_000)}!`;
    // Warm up, then time: the length rule answers before the pattern is tried.
    commit(grid, 'p0', long);
    const started = performance.now();
    for (let k = 0; k < 20; k++) {
      expect(commit(grid, 'p0', long)).to.equal('Must be at most 256 characters');
      expect(commit(grid, 'p1', long)).to.equal('Must be at most 256 characters');
    }
    const each = (performance.now() - started) / 40;
    expect(each).to.be.lessThan(25);
    expect(data[0].p0).to.equal('');
    // The same holds for a paste, which validates without an editor.
    grid.ranges = [{ startRow: 0, startColumn: 'p0', endColumn: 'p1' }];
    await grid.whenIdle();
    const before = performance.now();
    const detail = grid.paste(`${long}\t${long}`);
    expect(performance.now() - before).to.be.lessThan(200);
    expect(detail?.applied).to.equal(0);
    expect(detail?.rejected.map((entry) => entry.reason)).to.deep.equal(['invalid', 'invalid']);
    // maxLength above the cap is cut to it while a pattern is set.
    const capped = await mount({
      columns: [{ id: 'a', editable: true, editor: { pattern: '\\w+', maxLength: 50_000 } }],
      data: [{ a: '' }],
      editMode: 'apply',
    });
    expect(commit(capped, 'a', 'x'.repeat(257))).to.equal('Must be at most 256 characters');
    expect(commit(capped, 'a', 'x'.repeat(256))).to.equal('ok');
  });
});
