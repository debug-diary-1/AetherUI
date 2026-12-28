import { expect } from '@open-wc/testing';
import { defineAll } from '@aetherui-kit/core';
import { componentCatalog, renderAgentUi, validateAgentUi } from '../src/index';

defineAll();

/** A numeric property of a core element and the range a document may use. */
interface Range {
  tag: string;
  name: string;
  /** Least value, or the value just below which the range starts (`above`). */
  min: number;
  max: number;
  whole: boolean;
  /** The least value itself is outside the range. */
  above?: true;
}

const TIMER = 2_147_483_647;
const SAFE = 9_007_199_254_740_991;
const RANGES: Range[] = [
  { tag: 'ae-autocomplete', name: 'maxItems', min: 0, max: 10_000, whole: true },
  { tag: 'ae-autocomplete', name: 'minChars', min: 0, max: 1000, whole: true },
  { tag: 'ae-file-picker', name: 'maxSize', min: 1, max: 1e15, whole: true },
  { tag: 'ae-file-picker', name: 'maxFiles', min: 1, max: 10_000, whole: true },
  { tag: 'ae-input', name: 'minlength', min: 0, max: 1_000_000, whole: true },
  { tag: 'ae-input', name: 'maxlength', min: 0, max: 1_000_000, whole: true },
  { tag: 'ae-input', name: 'min', min: -1e15, max: 1e15, whole: false },
  { tag: 'ae-input', name: 'max', min: -1e15, max: 1e15, whole: false },
  { tag: 'ae-input', name: 'step', min: 0, max: 1e15, whole: false, above: true },
  { tag: 'ae-pagination', name: 'currentPage', min: 1, max: SAFE, whole: true },
  { tag: 'ae-pagination', name: 'totalPages', min: 0, max: SAFE, whole: true },
  { tag: 'ae-pagination', name: 'siblingCount', min: 0, max: 10, whole: true },
  { tag: 'ae-popover', name: 'offset', min: -10_000, max: 10_000, whole: false },
  { tag: 'ae-progress', name: 'value', min: 0, max: 1e15, whole: false },
  { tag: 'ae-progress', name: 'max', min: 0, max: 1e15, whole: false, above: true },
  { tag: 'ae-textarea', name: 'rows', min: 1, max: 1000, whole: true },
  { tag: 'ae-textarea', name: 'minlength', min: 0, max: 1_000_000, whole: true },
  { tag: 'ae-textarea', name: 'maxlength', min: 0, max: 1_000_000, whole: true },
  { tag: 'ae-toast', name: 'duration', min: 0, max: TIMER, whole: false },
  { tag: 'ae-tooltip', name: 'hoverDelay', min: 0, max: TIMER, whole: false },
  { tag: 'ae-tooltip', name: 'hideDelay', min: 0, max: TIMER, whole: false },
  { tag: 'ae-treeview', name: 'indentSize', min: 0, max: 1000, whole: false },
];

const verdict = (tag: string, name: string, value: unknown): string => {
  const result = validateAgentUi({
    version: '1',
    root: { component: tag, props: { [name]: value } },
  });
  return result.ok
    ? 'ok'
    : result.issues.map((issue) => `${issue.code} ${issue.path}: ${issue.message}`).join('; ');
};
/** The next number above or below: one for a whole number, the next float otherwise. */
const beyond = (value: number, direction: 1 | -1, whole: boolean): number => {
  if (whole) return value + direction;
  if (value === 0) return direction * Number.MIN_VALUE;
  const step = Math.max(Math.abs(value) * 2 ** -52, Number.MIN_VALUE);
  return value + direction * step;
};

describe('@aetherui-kit/agent numeric ranges of the core elements', () => {
  it('lists every numeric property of a core element', () => {
    const listed = new Set(RANGES.map(({ tag, name }) => `${tag}.${name}`));
    const numeric: string[] = [];
    for (const component of componentCatalog) {
      if (component.tagName === 'ae-grid') continue;
      for (const property of component.properties)
        if (/\bnumber\b/.test(property.type)) numeric.push(`${component.tagName}.${property.name}`);
    }
    expect(numeric.sort()).to.deep.equal([...listed].sort());
  });

  for (const range of RANGES) {
    const { tag, name, min, max, whole } = range;
    it(`${tag} ${name}: accepted inside its range, refused outside it`, () => {
      const least = range.above ? beyond(min, 1, false) : min;
      expect(verdict(tag, name, least), 'least').to.equal('ok');
      expect(verdict(tag, name, max), 'most').to.equal('ok');

      const below = verdict(tag, name, range.above ? min : beyond(min, -1, whole));
      expect(below, 'below').to.match(new RegExp(`^limit-exceeded \\$\\.root\\.props\\.${name}: `));
      // The message names the limit that was passed.
      expect(below).to.contain(range.above ? `greater than ${min}` : `between ${min} and ${max}`);

      const above = verdict(tag, name, beyond(max, 1, whole));
      expect(above, 'above').to.match(new RegExp(`^limit-exceeded \\$\\.root\\.props\\.${name}: `));
      expect(above).to.contain(String(max));

      for (const far of [-1e300, 1e300, 4.2e19])
        expect(verdict(tag, name, far), String(far)).to.match(/^limit-exceeded /);

      const fraction = verdict(tag, name, (range.above ? 1 : Math.max(min, 1)) + 0.5);
      if (whole) expect(fraction).to.match(/^invalid-property .*integer/);
      else expect(fraction).to.equal('ok');

      for (const other of ['7', true, null, [7], { value: 7 }])
        expect(verdict(tag, name, other), JSON.stringify(other)).to.match(/^invalid-property /);
    });
  }

  describe('what passes is drawn as written', () => {
    let surface: HTMLElement;
    beforeEach(() => {
      surface = document.createElement('div');
      document.body.append(surface);
    });
    afterEach(() => surface.remove());

    const entries = (element: Element): number => element.shadowRoot!.querySelectorAll('li').length;

    it('ae-pagination shows the most siblings a document may ask for, and no more when asked', async () => {
      renderAgentUi(surface, {
        version: '1',
        root: {
          component: 'ae-pagination',
          props: { currentPage: 60, totalPages: 120, siblingCount: 10, showPrevNext: false },
        },
      });
      const pagination = surface.querySelector('ae-pagination')!;
      await pagination.updateComplete;
      // First, gap, ten on each side of the current page, gap, last.
      expect(entries(pagination)).to.equal(25);
      expect(
        pagination.shadowRoot!.querySelector('[aria-current="page"]')!.textContent!.trim(),
      ).to.equal('60');

      // One more than a document may ask for, set by the page: the element draws the same.
      pagination.siblingCount = 11;
      await pagination.updateComplete;
      expect(entries(pagination)).to.equal(25);
    });

    it('ae-pagination takes the largest page numbers a document may hold', async () => {
      renderAgentUi(surface, {
        version: '1',
        root: {
          component: 'ae-pagination',
          props: { currentPage: SAFE, totalPages: SAFE, siblingCount: 0, showPrevNext: false },
        },
      });
      const pagination = surface.querySelector('ae-pagination')!;
      await pagination.updateComplete;
      const text = [...pagination.shadowRoot!.querySelectorAll('button')].map((button) =>
        button.textContent!.trim(),
      );
      expect(text).to.deep.equal(['1', String(SAFE - 2), String(SAFE - 1), String(SAFE)]);
    });

    it('ae-toast keeps a toast with the longest duration open', async () => {
      renderAgentUi(surface, {
        version: '1',
        root: { component: 'ae-toast', props: { duration: TIMER }, children: ['Saved'] },
      });
      const toast = surface.querySelector('ae-toast')!;
      let closed = 0;
      toast.addEventListener('ae-close', () => (closed += 1));
      await new Promise((done) => setTimeout(done, 60));
      expect(closed).to.equal(0);
      expect(toast.duration).to.equal(TIMER);
    });
  });

  it('nothing is drawn for a document with a number outside its range', () => {
    const surface = document.createElement('div');
    document.body.append(surface);
    for (const props of [
      { totalPages: 3_600_000, siblingCount: 480_000 },
      { totalPages: 12, siblingCount: 64 },
      { totalPages: 12.5 },
    ]) {
      expect(() =>
        renderAgentUi(surface, { version: '1', root: { component: 'ae-pagination', props } }),
      ).to.throw();
      expect(surface.childElementCount).to.equal(0);
    }
    surface.remove();
  });
});
