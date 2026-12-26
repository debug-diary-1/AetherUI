import { expect } from '@open-wc/testing';
import { defineAeGrid } from '@aetherui-kit/grid';
import type { AeGrid } from '@aetherui-kit/grid';
import { validateAgentUi } from '../src/index';
import { patternCost } from '../src/pattern-cost';
import { gridWouldKeep, isSafePattern, screenPattern } from '../src/pattern-screen';
import { everydayPatterns } from './fixtures/everyday-patterns';

defineAeGrid();

const doc = (root: unknown) => ({ version: '1', root });
const input = (pattern: string) =>
  doc({ component: 'ae-input', props: { label: 'Code', pattern } });
const editor = (pattern: string) =>
  doc({
    component: 'ae-grid',
    props: { columns: [{ id: 'a', editable: true, editor: { pattern } }] },
  });
const issuesOf = (document: unknown) => {
  const result = validateAgentUi(document);
  return result.ok ? [] : result.issues;
};
const compiles = (pattern: string, flag: string): boolean => {
  try {
    new RegExp(`^(?:${pattern})$`, flag);
    return true;
  } catch {
    return false;
  }
};

/** Text of `length` characters made of `unit`, ending in a character that makes the match fail. */
const hostile = (unit: string, length: number, end = '!') =>
  `${unit.repeat(Math.ceil(length / unit.length)).slice(0, length - 1)}${end}`;

/** The longest one cold match of `pattern` takes over texts built to fail late, in milliseconds. */
function slowestMatch(pattern: string, sample: string): number {
  const units = ['a', 'A', '1', ' ', '.', '-', '@', 'a1', 'a.', 'a-', 'a@', '1.', 'a ', 'ab'];
  if (sample) units.push(sample, sample.slice(0, 3), sample.slice(-3));
  let slowest = 0;
  for (const unit of units) {
    for (const end of ['!', '']) {
      const compiled = new RegExp(`^(?:${pattern})$`, 'u');
      const text = hostile(unit, 256, end);
      const started = performance.now();
      compiled.test(text);
      slowest = Math.max(slowest, performance.now() - started);
    }
  }
  return slowest;
}

describe('@aetherui-kit/agent pattern screen', () => {
  describe('everyday validation patterns', () => {
    const refusedAnywhere = ['email, non-space', 'email, anything'];
    /**
     * What `<ae-grid>` itself would ignore although the validator would accept it elsewhere:
     * nothing, since the grid looks as closely at a pattern as the validator does.
     */
    const refusedByTheGrid: string[] = [];

    it('is a list of more than 100 patterns that do what their names say', () => {
      expect(everydayPatterns.length).to.be.greaterThan(100);
      expect(new Set(everydayPatterns.map(([name]) => name)).size).to.equal(
        everydayPatterns.length,
      );
      for (const [name, pattern, accepts, refuses] of everydayPatterns) {
        const compiled = new RegExp(`^(?:${pattern})$`, 'u');
        expect(compiled.test(accepts), `${name} accepts ${accepts}`).to.equal(true);
        expect(compiled.test(refuses), `${name} refuses ${refuses}`).to.equal(false);
      }
    });

    it('refuses two of them: three repetitions that can trade characters', () => {
      const refused = everydayPatterns
        .filter(([, pattern]) => !isSafePattern(pattern))
        .map(([name]) => name);
      expect(refused).to.deep.equal(refusedAnywhere);
      for (const [name, pattern] of everydayPatterns) {
        if (refusedAnywhere.includes(name)) expect(screenPattern(pattern), name).to.equal('slow');
      }
    });

    it('accepts for a grid editor what the grid itself keeps', async () => {
      const refused = everydayPatterns
        .filter(([, pattern]) => issuesOf(editor(pattern)).length > 0)
        .map(([name]) => name);
      expect([...refused].sort()).to.deep.equal([...refusedAnywhere, ...refusedByTheGrid].sort());
      for (const [name, pattern] of everydayPatterns) {
        if (!refused.includes(name)) continue;
        expect(
          issuesOf(editor(pattern)).map((issue) => `${issue.code} ${issue.path}`),
          name,
        ).to.deep.equal(['unsafe-pattern $.root.props.columns[0].editor.pattern']);
      }

      // The grid warns about a pattern it ignores: none of the accepted ones, all of the others
      // that only its own screen refuses.
      const warnings: string[] = [];
      const original = console.warn;
      console.warn = (...args: unknown[]) => warnings.push(args.join(' '));
      const element = document.createElement('ae-grid') as AeGrid;
      document.body.append(element);
      const columnsOf = (names: readonly string[]) =>
        everydayPatterns
          .filter(([name]) => names.includes(name))
          .map(([, pattern], index) => ({ id: `c${index}`, editable: true, editor: { pattern } }));
      try {
        element.data = [{}];
        const accepted = everydayPatterns.map(([name]) => name).filter((n) => !refused.includes(n));
        element.columns = columnsOf(accepted);
        await element.whenIdle();
        expect(warnings.filter((text) => text.includes('pattern'))).to.deep.equal([]);
        element.columns = columnsOf(refusedByTheGrid);
        await element.whenIdle();
        expect(warnings.filter((text) => text.includes('pattern'))).to.have.length(
          refusedByTheGrid.length,
        );
      } finally {
        console.warn = original;
        element.remove();
      }
    });

    it('agrees with the grid on every everyday pattern and on the hostile ones', async () => {
      const hostilePatterns = [
        '(a+)+',
        '(a|ab)*',
        '(a|a)*',
        '(a*)*',
        '(a?){20}',
        '(.*a){12}',
        '([a-z]+)*',
        '(-[a-z-]+)*',
        '(-?[a-z]+)*',
        '([-a-z]+)*',
        String.raw`(\d+\.?)*`,
        '(a+b?)+a',
        '(a?b?)+',
        '(x+x+)+y',
        '(ab|ac)*',
        String.raw`(\w+\s?)*`,
        'a(?=b)',
        '(?<=a)b',
        '(?<!a)b',
        '(?=(a+)+b)a',
        String.raw`.+@.+\..+`,
        String.raw`\w+a\w+b\w+c`,
        'a*a*a*b',
        'a*a*a*a*b',
        String.raw`(a)\1+`,
        String.raw`(?<n>a+)\k<n>*`,
        '(a{1,})+',
        '([a-z]{0,10000000})+',
        String.raw`(\u{1,})+`,
        '(?:a|b|ab)*c',
        '(?:a+a+)+b',
        String.raw`^(\w+\s?)+$`,
        '(.*)*',
        '(?:.*){9}x',
        'a{1,',
      ];
      const patterns = [...everydayPatterns.map(([, pattern]) => pattern), ...hostilePatterns];
      // What the grid does with each: it warns once about every pattern it ignores.
      const warnings: string[] = [];
      const original = console.warn;
      console.warn = (...args: unknown[]) => warnings.push(args.join(' '));
      const element = document.createElement('ae-grid') as AeGrid;
      document.body.append(element);
      const keptByTheGrid: boolean[] = [];
      try {
        element.data = [{}];
        for (const pattern of patterns) {
          warnings.length = 0;
          element.columns = [{ id: 'a', editable: true, editor: { pattern } }];
          await element.whenIdle();
          keptByTheGrid.push(!warnings.some((text) => text.includes('pattern')));
        }
      } finally {
        console.warn = original;
        element.remove();
      }
      patterns.forEach((pattern, index) => {
        // The validator's copy of the grid's answer is the grid's answer.
        expect(gridWouldKeep(pattern), pattern).to.equal(keptByTheGrid[index]);
        // And the validator never accepts for an editor what the grid would ignore.
        if (isSafePattern(pattern, 'grid')) expect(keptByTheGrid[index], pattern).to.equal(true);
      });
      // Of the hostile ones the grid keeps only what its count always kept: three open-ended
      // repetitions (the validator refuses those) and a named group read once.
      const keptHostile = hostilePatterns.filter(
        (_, index) => keptByTheGrid[everydayPatterns.length + index],
      );
      expect(keptHostile).to.deep.equal([
        String.raw`.+@.+\..+`,
        String.raw`\w+a\w+b\w+c`,
        'a*a*a*b',
      ]);
      for (const pattern of keptHostile)
        expect(isSafePattern(pattern, 'grid'), pattern).to.equal(false);
    });

    it('refuses the same two for a text input', () => {
      for (const [name, pattern] of everydayPatterns) {
        const issues = issuesOf(input(pattern));
        if (refusedAnywhere.includes(name)) {
          expect(
            issues.map((issue) => `${issue.code} ${issue.path}`),
            name,
          ).to.deep.equal(['unsafe-pattern $.root.props.pattern']);
        } else {
          expect(issues, name).to.deep.equal([]);
        }
      }
      // A browser compiles the pattern of an input with the "v" flag and ignores one that is not
      // valid that way, most often for a hyphen that is not escaped inside a class. Such a
      // pattern never runs, so it is not refused; the input then checks nothing.
      const notApplied = everydayPatterns.filter(([, pattern]) => !compiles(pattern, 'v'));
      expect(notApplied.length).to.equal(25);
      for (const [name, pattern] of notApplied) {
        if (refusedAnywhere.includes(name)) continue;
        expect(screenPattern(pattern, 'input'), name).to.equal('ok');
      }
      // Written the way a browser reads them, they pass too.
      for (const pattern of [
        String.raw`[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}`,
        String.raw`[\w.+\-]+@[\w\-]+\.[\w.\-]+`,
        String.raw`[a-z0-9_]+([.\-][a-z0-9_]+)*`,
        String.raw`\+?[0-9 \(\)\-]{7,20}`,
        String.raw`\p{L}+([ '\-]\p{L}+)*`,
        String.raw`https?://[\w.\-]+(:\d+)?(/\S*)?`,
      ]) {
        expect(compiles(pattern, 'u') && compiles(pattern, 'v'), pattern).to.equal(true);
        expect(issuesOf(input(pattern)), pattern).to.deep.equal([]);
      }
    });

    it('matches every accepted one against hostile text in a few milliseconds', () => {
      let slowest = 0;
      let slowestName = '';
      for (const [name, pattern, sample] of everydayPatterns) {
        if (!isSafePattern(pattern)) continue;
        const time = slowestMatch(pattern, sample);
        if (time > slowest) [slowest, slowestName] = [time, name];
      }
      // About 3 ms on the machine this was written on; the bound leaves room for a busy one.
      expect(slowest, slowestName).to.be.lessThan(100);
    });
  });

  describe('what the closer analysis decides', () => {
    it('lets a group repeat when the next character says where a pass begins', () => {
      for (const pattern of [
        '[a-z0-9]+(-[a-z0-9]+)*',
        '[A-Za-z]+( [A-Za-z]+)*',
        String.raw`\d+(\.\d+){0,2}`,
        String.raw`(\d{1,3}\.){3}\d{1,3}`,
        String.raw`([a-z0-9-]+\.)+[a-z]{2,}`,
        '(a|b)*c',
        '(ab|cd)+',
        '(a*b)*c',
        '((a|b)c)*d',
        String.raw`(0|[1-9]\d*)\.(0|[1-9]\d*)`,
        // Any number of repetitions, when each ends at a character it cannot match.
        'a*b*c*d*e*',
        String.raw`\d+\.\d+\.\d+\.\d+`,
        // Anchors are what the pattern has anyway; a lookahead at the start is checked once.
        String.raw`^\d{5}$`,
        String.raw`(?=.*\d)(?=.*[a-z]).{8,}`,
        String.raw`(?!0+$)\d{4}`,
        // A bounded number of passes multiplies a bounded number of ways.
        String.raw`((25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(25[0-5]|2[0-4]\d|1?\d?\d)`,
      ]) {
        expect(screenPattern(pattern), pattern).to.equal('ok');
      }
    });

    it('refuses a repeated group whose passes can share characters', () => {
      for (const pattern of [
        '(a+)+',
        '(a|ab)*',
        '(a|a)*',
        '(a*)*',
        '(a?){20}',
        '(.*a){12}',
        '([a-z]+)*',
        // The character that starts a pass can also continue the one before.
        '(-[a-z-]+)*',
        '(-?[a-z]+)*',
        '([-a-z]+)*',
        String.raw`(\d+\.?)*`,
        '(a+b?)+a',
        '(a?b?)+',
        '(x+x+)+y',
        '(ab|ac)*',
        String.raw`(\w+\s?)*`,
        // Lookarounds anywhere else, and a lookahead that is itself unbounded.
        'a(?=b)',
        '(?<=a)b',
        '(?<!a)b',
        '(?=(a+)+b)a',
        // Three repetitions that can trade characters, even with literals between them.
        String.raw`.+@.+\..+`,
        String.raw`\w+a\w+b\w+c`,
        'a*a*a*b',
      ]) {
        expect(screenPattern(pattern), pattern).to.equal('slow');
      }
      expect(screenPattern('')).to.equal('invalid');
      expect(screenPattern('(a')).to.equal('invalid');
      expect(screenPattern('a'.repeat(257))).to.equal('invalid');
    });

    it('gives no estimate for what it does not read, and 0 for a pattern with no choice to try', () => {
      expect(patternCost('[a-z0-9]+(-[a-z0-9]+)*')).to.equal(0);
      expect(patternCost(String.raw`\p{L}+([ '-]\p{L}+)*`)).to.equal(0);
      expect(patternCost(String.raw`\p{L}+(\p{Lu}\p{L}+)*`)).to.equal(Infinity);
      // One repetition that can trade characters, in text of up to 64 characters.
      expect(patternCost('a*a*b')).to.equal(64 * 64);
      expect(patternCost('(a)\\1')).to.equal(Infinity);
      expect(patternCost('(?<year>\\d{4})')).to.equal(Infinity);
      expect(patternCost('[a&&b]+')).to.equal(Infinity);
      expect(patternCost('('.repeat(18) + 'a' + ')'.repeat(18))).to.equal(Infinity);
    });

    it('reads a class the way the engine does', () => {
      // Each pair: a repetition and the character after it. Accepted with no ways to try only
      // when the class cannot match that character, which is what the engine says too.
      const classes = [
        '[a-f]',
        '[^a-f]',
        String.raw`[\d_]`,
        String.raw`[^\w-]`,
        String.raw`[\s,;]`,
        String.raw`[\u0041-\u005a]`,
        String.raw`[\u{1F600}-\u{1F64F}]`,
        String.raw`[\x41\cJ\t]`,
        String.raw`[\]\\^-]`,
        '[-a]',
        '[a-]',
        String.raw`\D`,
        String.raw`\W`,
        String.raw`\S`,
        '.',
        String.raw`\p{Lu}`,
        String.raw`[\p{L}\d]`,
        String.raw`[^\p{L}]`,
      ];
      const characters = ['a', 'g', 'A', '5', '_', '-', ' ', ',', '\n', '\t', ']', '^', '\\'];
      const literal = (ch: string) =>
        '\\^$.*+?()[]{}|/'.includes(ch)
          ? `\\${ch}`
          : ch === '\n'
            ? '\\n'
            : ch === '\t'
              ? '\\t'
              : ch === '-'
                ? '\\x2d'
                : ch;
      for (const set of classes) {
        for (const ch of characters) {
          const matches = new RegExp(`^${set}$`, 'u').test(ch);
          const cost = patternCost(`${set}+${literal(ch)}x`);
          expect(cost === 0, `${set} then ${JSON.stringify(ch)}`).to.equal(!matches);
        }
      }
      expect(patternCost('\u{1F600}+\u{1F601}')).to.equal(0);
      expect(patternCost(String.raw`\uD83D\uDE00+\u{1F600}x`)).to.be.greaterThan(0);
    });

    it('accepts nothing in a sweep of composed patterns that takes long to match', function () {
      this.timeout(120_000);
      const parts = [
        'a',
        'a+',
        'a*',
        'a?',
        '[ab]+',
        'b',
        '-',
        '(?:a|b)',
        '(?:-a+)',
        '(?:a+-)',
        '.*',
      ];
      const suffixes = ['', '+', '*', '?', '{2}', '{1,3}', '{2,}'];
      const texts = ['a', 'ab', '-a', 'a-', 'aab', 'b', '-'].flatMap((unit) => [
        hostile(unit, 256),
        hostile(unit, 256, ''),
      ]);
      let accepted = 0;
      let refused = 0;
      let slowest = 0;
      let slowestPattern = '';
      for (const first of parts) {
        for (const second of parts) {
          for (const suffix of suffixes) {
            for (const last of ['', 'a', 'b', '-', 'a*', '[ab]+']) {
              const pattern = `(?:${first}${second})${suffix}${last}`;
              if (!isSafePattern(pattern)) {
                refused += 1;
                continue;
              }
              accepted += 1;
              const compiled = new RegExp(`^(?:${pattern})$`, 'u');
              const started = performance.now();
              for (const text of texts) compiled.test(text);
              const time = performance.now() - started;
              if (time > slowest) [slowest, slowestPattern] = [time, pattern];
            }
          }
        }
      }
      expect(accepted).to.be.greaterThan(1000);
      expect(refused).to.be.greaterThan(1000);
      // Fourteen texts of 256 characters each; a pattern that backtracks without bound takes seconds.
      expect(slowest, slowestPattern).to.be.lessThan(250);
    });
  });

  describe('a pattern for a text input', () => {
    it('refuses a class that the "v" flag reads as a set operation', () => {
      for (const pattern of ['[a&&b]+', '[^a&&b]+x', '[ --a]+', '[!--]']) {
        expect(screenPattern(pattern, 'input'), pattern).to.equal('browser');
      }
      // Outside a class, and escaped, they are characters under either flag.
      for (const pattern of ['a&&b', 'a--b', String.raw`[a\-\-b]+`, '[&a&]+']) {
        expect(screenPattern(pattern, 'input'), pattern).to.equal('ok');
      }
    });

    it('takes a lookahead at the start, as a grid editor does', () => {
      const password = String.raw`(?=.*\d)(?=.*[a-z])(?=.*[A-Z]).{8,}`;
      expect(issuesOf(input(password))).to.deep.equal([]);
      expect(issuesOf(editor(password))).to.deep.equal([]);
      expect(gridWouldKeep(password)).to.equal(true);
      // Anywhere else a lookahead is not read, by either.
      expect(issuesOf(editor('a(?=b)b')).map((issue) => issue.code)).to.deep.equal([
        'unsafe-pattern',
      ]);
    });
  });
});
