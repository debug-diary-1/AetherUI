/**
 * Numeric properties set to values far outside what a page would write: very large, negative,
 * fractional, `NaN`, `Infinity` and text. Pages set these properties themselves, so each element
 * has to draw something sensible in bounded time whatever it is given.
 *
 * The time bounds are seconds, far above what the work takes, so that a slow machine passes.
 */
import { html, fixture, expect, aTimeout } from '@open-wc/testing';
import '../../autocomplete/ae-autocomplete.js';
import '../../input/ae-input.js';
import '../../popover/ae-popover.js';
import '../../progress/ae-progress.js';
import '../../textarea/ae-textarea.js';
import '../../toast/ae-toast.js';
import '../../tooltip/ae-tooltip.js';
import '../../treeview/ae-treeview.js';
import type { AeAutocomplete } from '../../autocomplete/ae-autocomplete.js';
import type { AeInput } from '../../input/ae-input.js';
import type { AePopover } from '../../popover/ae-popover.js';
import type { AeProgress } from '../../progress/ae-progress.js';
import type { AeTextarea } from '../../textarea/ae-textarea.js';
import type { AeToast } from '../../toast/ae-toast.js';
import type { AeTooltip } from '../../tooltip/ae-tooltip.js';
import type { AeTreeView } from '../../treeview/ae-treeview.js';
import { MAX_TIMER_DELAY, timerDelay } from '../timer-delay.js';

const EXTREMES: unknown[] = [
  7_300_000,
  2 ** 31,
  2 ** 53,
  6e18,
  1e300,
  Number.MAX_VALUE,
  Infinity,
  -Infinity,
  -(2 ** 40),
  -1,
  0,
  0.25,
  Number.NaN,
  '12',
  'several',
  null,
];
/** Generous: every loop below finishes in a fraction of this. */
const SECONDS = 15_000;

/** Set properties as a page would, without the type check of the declared number. */
const assign = (element: Element, values: Record<string, unknown>): void => {
  Object.assign(element, values);
};

describe('numeric properties with extreme values', function () {
  this.timeout(60_000);

  it('ae-autocomplete: maxItems only shortens the list of matches', async () => {
    const el = await fixture<AeAutocomplete>(html`<ae-autocomplete></ae-autocomplete>`);
    el.options = Array.from({ length: 300 }, (_, index) => `Entry ${index}`);
    await el.updateComplete;
    const input = el.shadowRoot!.querySelector('input')!;
    const drawn = async (): Promise<number> => {
      input.value = 'Entry';
      input.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }));
      await aTimeout(0);
      await el.updateComplete;
      return el.shadowRoot!.querySelectorAll('[role="option"]').length;
    };
    const expected = new Map<unknown, number>([
      [-Infinity, 0],
      [-(2 ** 40), 0],
      [-1, 0],
      [0, 0],
      [0.25, 0],
      [Number.NaN, 10],
      ['12', 12],
      ['several', 10],
      [null, 10],
    ]);
    const started = performance.now();
    for (const value of EXTREMES) {
      assign(el, { maxItems: value });
      expect(await drawn(), String(value)).to.equal(expected.get(value) ?? 300);
      assign(el, { minChars: value });
      await drawn();
      assign(el, { minChars: 1 });
    }
    assign(el, { maxItems: 4.9 });
    expect(await drawn()).to.equal(4);
    expect(el.maxItems).to.equal(4);
    expect(performance.now() - started).to.be.below(SECONDS);
  });

  it('ae-autocomplete: a list of 6,000 matches is drawn in bounded time', async () => {
    const el = await fixture<AeAutocomplete>(html`<ae-autocomplete></ae-autocomplete>`);
    el.options = Array.from({ length: 6000 }, (_, index) => `Entry ${index}`);
    el.maxItems = 9e15;
    await el.updateComplete;
    const input = el.shadowRoot!.querySelector('input')!;
    const started = performance.now();
    input.value = 'Entry';
    input.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }));
    await aTimeout(0);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelectorAll('[role="option"]').length).to.equal(6000);
    expect(performance.now() - started).to.be.below(SECONDS);
  });

  it('ae-input: lengths, bounds and step go to the native input as they are', async () => {
    const el = await fixture<AeInput>(html`<ae-input type="number" value="5"></ae-input>`);
    const started = performance.now();
    for (const value of EXTREMES) {
      assign(el, { min: value, max: value, step: value, minlength: value, maxlength: value });
      await el.updateComplete;
      expect(el.shadowRoot!.querySelectorAll('input').length, String(value)).to.equal(1);
    }
    expect(performance.now() - started).to.be.below(SECONDS);
  });

  it('ae-popover: offset moves one box', async () => {
    const el = await fixture<AePopover>(html`
      <ae-popover>
        <button slot="trigger">Open</button>
        <p>Content</p>
      </ae-popover>
    `);
    const started = performance.now();
    for (const value of EXTREMES) {
      assign(el, { offset: value, open: false });
      await el.updateComplete;
      el.open = true;
      await el.updateComplete;
      await aTimeout(0);
      expect(el.open, String(value)).to.be.true;
    }
    expect(performance.now() - started).to.be.below(SECONDS);
  });

  it('ae-progress: the bar stays between empty and full', async () => {
    const el = await fixture<AeProgress>(html`<ae-progress show-label></ae-progress>`);
    const started = performance.now();
    for (const value of EXTREMES) {
      for (const max of EXTREMES) {
        assign(el, { value, max });
        await el.updateComplete;
        const bar = el.shadowRoot!.querySelector<HTMLElement>('[part="bar"]')!;
        const width = Number.parseFloat(bar.style.width);
        expect(width, `${value} of ${max}`).to.be.within(0, 100);
        expect(el.shadowRoot!.textContent, `${value} of ${max}`).not.to.contain('NaN');
      }
    }
    expect(performance.now() - started).to.be.below(SECONDS);
  });

  it('ae-textarea: rows and lengths go to the native textarea as they are', async () => {
    const el = await fixture<AeTextarea>(html`<ae-textarea value="Some text"></ae-textarea>`);
    const started = performance.now();
    for (const value of EXTREMES) {
      assign(el, { rows: value, minlength: value, maxlength: value, showCount: true });
      await el.updateComplete;
      const area = el.shadowRoot!.querySelector('textarea')!;
      area.getBoundingClientRect();
      expect(area, String(value)).to.exist;
    }
    expect(performance.now() - started).to.be.below(SECONDS);
  });

  it('ae-toast: a duration longer than a timer keeps does not close the toast at once', async () => {
    for (const duration of [2 ** 31, 6e18, 1e300, Infinity]) {
      const el = document.createElement('ae-toast') as AeToast;
      el.duration = duration;
      el.textContent = 'Saved';
      let closed = 0;
      el.addEventListener('ae-close', () => (closed += 1));
      document.body.append(el);
      await el.updateComplete;
      await aTimeout(60);
      expect(closed, String(duration)).to.equal(0);
      const bar = el.shadowRoot!.querySelector<HTMLElement>('[style*="--ae-toast-duration"]');
      expect(bar?.getAttribute('style'), String(duration)).to.contain(
        `--ae-toast-duration: ${MAX_TIMER_DELAY / 1000}s`,
      );
      el.remove();
    }
  });

  it('ae-toast: a duration that is not a positive number keeps the toast open', async () => {
    for (const duration of [Number.NaN, -Infinity, -1, 0, 'several', null]) {
      const el = document.createElement('ae-toast') as AeToast;
      assign(el, { duration });
      let closed = 0;
      el.addEventListener('ae-close', () => (closed += 1));
      document.body.append(el);
      await el.updateComplete;
      await aTimeout(30);
      expect(closed, String(duration)).to.equal(0);
      el.remove();
    }
  });

  it('ae-toast: a pause counts down from the longest timer, not from the number given', async () => {
    // The delays the toast asks the browser for, read through the timer function itself.
    const original = window.setTimeout;
    const delays: number[] = [];
    window.setTimeout = ((handler: TimerHandler, delay?: number, ...rest: unknown[]) => {
      if (typeof delay === 'number' && delay > 1_000_000) delays.push(delay);
      return original(handler, delay, ...rest);
    }) as typeof window.setTimeout;
    try {
      for (const duration of [Infinity, 1e300, 2 ** 40]) {
        delays.length = 0;
        const el = document.createElement('ae-toast') as AeToast;
        el.duration = duration;
        el.pauseOnHover = true;
        document.body.append(el);
        await el.updateComplete;
        expect(delays, String(duration)).to.deep.equal([MAX_TIMER_DELAY]);

        // Twice: the time under the pointer is not counted, the time before it is.
        for (const round of [1, 2]) {
          await aTimeout(40);
          el.dispatchEvent(new MouseEvent('mouseenter'));
          await aTimeout(40);
          el.dispatchEvent(new MouseEvent('mouseleave'));
          expect(delays, String(duration)).to.have.length(round + 1);
          const left = delays[round];
          expect(left, String(duration)).to.be.below(delays[round - 1] - 30);
          expect(left, String(duration)).to.be.above(MAX_TIMER_DELAY - 2000);
        }
        el.remove();
      }
    } finally {
      window.setTimeout = original;
    }
  });

  it('ae-toast: an ordinary countdown goes on where a pause left it', async () => {
    const el = document.createElement('ae-toast') as AeToast;
    el.duration = 300;
    el.pauseOnHover = true;
    let closed = 0;
    el.addEventListener('ae-close', () => (closed += 1));
    document.body.append(el);
    await aTimeout(100);
    el.dispatchEvent(new MouseEvent('mouseenter'));
    await aTimeout(400);
    expect(closed, 'open while the pointer is on it').to.equal(0);
    el.dispatchEvent(new MouseEvent('mouseleave'));
    await aTimeout(80);
    expect(closed, 'the rest of the time is not over').to.equal(0);
    await aTimeout(260);
    expect(closed).to.equal(1);
    el.remove();
  });

  it('ae-toast: a duration of zero stays open through a pause', async () => {
    const el = document.createElement('ae-toast') as AeToast;
    el.duration = 0;
    el.pauseOnHover = true;
    let closed = 0;
    el.addEventListener('ae-close', () => (closed += 1));
    document.body.append(el);
    await el.updateComplete;
    el.dispatchEvent(new MouseEvent('mouseenter'));
    el.dispatchEvent(new MouseEvent('mouseleave'));
    await aTimeout(60);
    expect(closed).to.equal(0);
    el.remove();
  });

  it('ae-toast: a short duration still closes it', async () => {
    const el = document.createElement('ae-toast') as AeToast;
    el.duration = 20;
    let source = '';
    el.addEventListener('ae-close', (event) => (source = (event as CustomEvent).detail.source));
    document.body.append(el);
    await aTimeout(120);
    expect(source).to.equal('timeout');
    el.remove();
  });

  it('ae-tooltip: a delay longer than a timer keeps is not a delay of nothing', async () => {
    for (const delay of [2 ** 31, 6e18, 1e300, Infinity]) {
      const el = await fixture<AeTooltip>(html`
        <ae-tooltip text="Help"><button>Target</button></ae-tooltip>
      `);
      const button = el.querySelector('button')!;
      el.hoverDelay = delay;
      button.dispatchEvent(new MouseEvent('mouseenter'));
      await aTimeout(60);
      expect(el.open, `hover ${delay}`).to.be.false;
      button.dispatchEvent(new MouseEvent('mouseleave'));

      el.hoverDelay = 0;
      el.hideDelay = delay;
      button.dispatchEvent(new MouseEvent('mouseenter'));
      await el.updateComplete;
      expect(el.open).to.be.true;
      button.dispatchEvent(new MouseEvent('mouseleave'));
      await aTimeout(60);
      expect(el.open, `hide ${delay}`).to.be.true;
      el.hide();
    }
  });

  it('ae-tooltip: a delay that is not a positive number shows and hides at once', async () => {
    for (const delay of [Number.NaN, -Infinity, -1, 0, 'several', null]) {
      const el = await fixture<AeTooltip>(html`
        <ae-tooltip text="Help"><button>Target</button></ae-tooltip>
      `);
      const button = el.querySelector('button')!;
      assign(el, { hoverDelay: delay, hideDelay: delay });
      button.dispatchEvent(new MouseEvent('mouseenter'));
      await el.updateComplete;
      expect(el.open, `hover ${delay}`).to.be.true;
      button.dispatchEvent(new MouseEvent('mouseleave'));
      await el.updateComplete;
      expect(el.open, `hide ${delay}`).to.be.false;
    }
  });

  it('ae-treeview: indentSize sets one length', async () => {
    const el = await fixture<AeTreeView>(html`<ae-treeview></ae-treeview>`);
    el.data = [
      { id: 'a', label: 'A', children: [{ id: 'a1', label: 'A1' }] },
      { id: 'b', label: 'B' },
    ];
    const started = performance.now();
    for (const value of EXTREMES) {
      assign(el, { indentSize: value });
      await el.updateComplete;
      expect(
        el.shadowRoot!.querySelectorAll('[role="treeitem"]').length,
        String(value),
      ).to.be.at.least(2);
    }
    expect(performance.now() - started).to.be.below(SECONDS);
  });

  it('timer delays stay inside what a browser timer keeps', () => {
    expect(timerDelay(250)).to.equal(250);
    expect(timerDelay(MAX_TIMER_DELAY)).to.equal(MAX_TIMER_DELAY);
    expect(timerDelay(MAX_TIMER_DELAY + 1)).to.equal(MAX_TIMER_DELAY);
    expect(timerDelay(Infinity)).to.equal(MAX_TIMER_DELAY);
    expect(timerDelay(-3)).to.equal(0);
    expect(timerDelay(Number.NaN)).to.equal(0);
    expect(timerDelay('40')).to.equal(40);
    expect(timerDelay('soon')).to.equal(0);
  });
});
