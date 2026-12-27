import { html, fixture, expect, oneEvent } from '@open-wc/testing';
import { AePagination } from '../ae-pagination.js';
import '../ae-pagination.js';
import {
  getComponentStyles,
  assertNoHardcodedColors,
  assertCSSVariablesUsed,
} from '../../test-utils/theme-test-helpers.js';

/** The button with this accessible name. */
const named = (el: AePagination, name: string): HTMLButtonElement =>
  Array.from(el.shadowRoot!.querySelectorAll('button')).find(
    (button) => button.getAttribute('aria-label') === name,
  )!;

describe('ae-pagination', () => {
  it('has correct default properties', async () => {
    const el = await fixture<AePagination>(html`<ae-pagination></ae-pagination>`);

    expect(el.currentPage).to.equal(1);
    expect(el.totalPages).to.equal(1);
    expect(el.showFirstLast).to.be.false;
    expect(el.showPrevNext).to.be.true;
    expect(el.size).to.equal('md');
  });

  it('sets properties from attributes', async () => {
    const el = await fixture<AePagination>(html`
      <ae-pagination current-page="5" total-pages="10" size="lg"></ae-pagination>
    `);

    expect(el.currentPage).to.equal(5);
    expect(el.totalPages).to.equal(10);
    expect(el.size).to.equal('lg');
  });

  it('emits ae-page-change event when page changes', async () => {
    const el = await fixture<AePagination>(html`
      <ae-pagination current-page="1" total-pages="5"></ae-pagination>
    `);

    const buttons = el.shadowRoot!.querySelectorAll('button');
    const nextButton = Array.from(buttons).find((btn) =>
      btn.getAttribute('aria-label')?.includes('Next'),
    );

    setTimeout(() => nextButton?.click());

    const event = await oneEvent(el, 'ae-page-change');
    expect(event).to.exist;
    expect(event.detail.page).to.equal(2);
  });

  it('disables previous button on first page', async () => {
    const el = await fixture<AePagination>(html`
      <ae-pagination current-page="1" total-pages="5"></ae-pagination>
    `);

    const buttons = el.shadowRoot!.querySelectorAll('button');
    const prevButton = Array.from(buttons).find((btn) =>
      btn.getAttribute('aria-label')?.includes('Previous'),
    );

    expect(prevButton?.disabled).to.be.true;
  });

  it('disables next button on last page', async () => {
    const el = await fixture<AePagination>(html`
      <ae-pagination current-page="5" total-pages="5"></ae-pagination>
    `);

    const buttons = el.shadowRoot!.querySelectorAll('button');
    const nextButton = Array.from(buttons).find((btn) =>
      btn.getAttribute('aria-label')?.includes('Next'),
    );

    expect(nextButton?.disabled).to.be.true;
  });

  it('shows first and last buttons when showFirstLast is true', async () => {
    const el = await fixture<AePagination>(html`
      <ae-pagination current-page="3" total-pages="10" show-first-last></ae-pagination>
    `);

    const buttons = el.shadowRoot!.querySelectorAll('button');
    const firstButton = Array.from(buttons).find((btn) =>
      btn.getAttribute('aria-label')?.includes('First'),
    );
    const lastButton = Array.from(buttons).find((btn) =>
      btn.getAttribute('aria-label')?.includes('Last'),
    );

    expect(firstButton).to.exist;
    expect(lastButton).to.exist;
  });

  it('hides first and last buttons when showFirstLast is false', async () => {
    const el = await fixture<AePagination>(html`
      <ae-pagination current-page="3" total-pages="10"></ae-pagination>
    `);

    el.showFirstLast = false;
    await el.updateComplete;

    const buttons = el.shadowRoot!.querySelectorAll('button');
    const firstButton = Array.from(buttons).find((btn) =>
      btn.getAttribute('aria-label')?.includes('First'),
    );
    const lastButton = Array.from(buttons).find((btn) =>
      btn.getAttribute('aria-label')?.includes('Last'),
    );

    expect(firstButton).to.not.exist;
    expect(lastButton).to.not.exist;
  });

  it('navigates to first page when first button is clicked', async () => {
    const el = await fixture<AePagination>(html`
      <ae-pagination current-page="5" total-pages="10" show-first-last></ae-pagination>
    `);

    const buttons = el.shadowRoot!.querySelectorAll('button');
    const firstButton = Array.from(buttons).find((btn) =>
      btn.getAttribute('aria-label')?.includes('First'),
    );

    setTimeout(() => firstButton?.click());

    const event = await oneEvent(el, 'ae-page-change');
    expect(event.detail.page).to.equal(1);
  });

  it('navigates to last page when last button is clicked', async () => {
    const el = await fixture<AePagination>(html`
      <ae-pagination current-page="1" total-pages="10" show-first-last></ae-pagination>
    `);

    const buttons = el.shadowRoot!.querySelectorAll('button');
    const lastButton = Array.from(buttons).find((btn) =>
      btn.getAttribute('aria-label')?.includes('Last'),
    );

    setTimeout(() => lastButton?.click());

    const event = await oneEvent(el, 'ae-page-change');
    expect(event.detail.page).to.equal(10);
  });

  it('applies size attribute correctly', async () => {
    const el = await fixture<AePagination>(html` <ae-pagination size="sm"></ae-pagination> `);

    expect(el.getAttribute('size')).to.equal('sm');
  });

  it('renders page number buttons', async () => {
    const el = await fixture<AePagination>(html`
      <ae-pagination current-page="3" total-pages="10"></ae-pagination>
    `);

    const pageButtons = el.shadowRoot!.querySelectorAll('[part="button"]');
    expect(pageButtons.length).to.be.greaterThan(0);
  });

  it('highlights current page button', async () => {
    const el = await fixture<AePagination>(html`
      <ae-pagination current-page="3" total-pages="10"></ae-pagination>
    `);

    const pageButtons = el.shadowRoot!.querySelectorAll('[part="button"]');
    const currentButton = Array.from(pageButtons).find((btn) => btn.classList.contains('active'));

    expect(currentButton).to.exist;
  });

  it('supports all size types', async () => {
    const sizes = ['sm', 'md', 'lg'];

    for (const size of sizes) {
      const el = await fixture<AePagination>(html`
        <ae-pagination size="${size}"></ae-pagination>
      `);

      expect(el.getAttribute('size')).to.equal(size);
    }
  });

  describe('Theme Integration', () => {
    it('uses CSS variables for pagination styling', async () => {
      const el = await fixture<AePagination>(html`<ae-pagination></ae-pagination>`);
      const stylesText = getComponentStyles(el);

      // Check that theme variables are used
      assertCSSVariablesUsed(
        stylesText,
        ['--ae-pagination-border', '--ae-pagination-bg', '--ae-pagination-color'],
        'Pagination',
      );
    });

    it('does not have hardcoded color fallbacks', async () => {
      const el = await fixture<AePagination>(html`<ae-pagination></ae-pagination>`);
      const stylesText = getComponentStyles(el);

      // Ensure no hardcoded colors in styles
      assertNoHardcodedColors(stylesText, { componentName: 'Pagination' });
    });

    it('computed styles exist at runtime', async () => {
      const el = await fixture<AePagination>(html`<ae-pagination></ae-pagination>`);
      await el.updateComplete;

      const base = el.shadowRoot!.querySelector('[part="base"]');
      expect(base).to.exist;

      const styles = window.getComputedStyle(base!);
      expect(styles).to.exist;
    });
  });

  describe('page buttons', () => {
    /** Wait for the element and for an update it may have asked for while updating. */
    const settled = async (el: AePagination): Promise<void> => {
      await el.updateComplete;
      await el.updateComplete;
    };
    const numbers = (el: AePagination): string[] =>
      Array.from(el.shadowRoot!.querySelectorAll('li'), (item) => {
        const button = item.querySelector('button');
        if (!button) return '…';
        return (button.getAttribute('aria-label') ?? '').startsWith('Page ')
          ? button.textContent!.trim()
          : '';
      }).filter(Boolean);

    it('draws the same buttons as before for ordinary values', async () => {
      const el = await fixture<AePagination>(html`
        <ae-pagination current-page="1" total-pages="7"></ae-pagination>
      `);
      expect(numbers(el)).to.deep.equal(['1', '2', '3', '4', '5', '6', '7']);

      el.totalPages = 20;
      await settled(el);
      expect(numbers(el)).to.deep.equal(['1', '2', '3', '4', '5', '…', '20']);

      el.currentPage = 10;
      await settled(el);
      expect(numbers(el)).to.deep.equal(['1', '…', '9', '10', '11', '…', '20']);

      el.currentPage = 19;
      await settled(el);
      expect(numbers(el)).to.deep.equal(['1', '…', '16', '17', '18', '19', '20']);

      el.siblingCount = 2;
      el.currentPage = 10;
      await settled(el);
      expect(numbers(el)).to.deep.equal(['1', '…', '8', '9', '10', '11', '12', '…', '20']);

      el.siblingCount = 0;
      await settled(el);
      expect(numbers(el)).to.deep.equal(['1', '…', '10', '…', '20']);
    });

    it('keeps the length of the row at an end of the range', async () => {
      // The siblings that do not fit before page 1 are drawn after it.
      const el = await fixture<AePagination>(html`
        <ae-pagination current-page="1" total-pages="80" sibling-count="10"></ae-pagination>
      `);
      const first = numbers(el);
      expect(first).to.have.length(25);
      expect(first.slice(0, 23)).to.deep.equal(Array.from({ length: 23 }, (_, i) => String(i + 1)));
      expect(first.slice(-2)).to.deep.equal(['…', '80']);

      el.currentPage = 80;
      await settled(el);
      const last = numbers(el);
      expect(last).to.have.length(25);
      expect(last.slice(0, 3)).to.deep.equal(['1', '…', '58']);
      expect(last.at(-1)).to.equal('80');
    });

    it('takes a sibling count of at most 10', async () => {
      const el = await fixture<AePagination>(html`
        <ae-pagination current-page="40" total-pages="80" sibling-count="10"></ae-pagination>
      `);
      const atLimit = numbers(el);
      expect(atLimit).to.have.length(25);
      expect(atLimit.slice(0, 3)).to.deep.equal(['1', '…', '30']);
      expect(atLimit.slice(-3)).to.deep.equal(['50', '…', '80']);

      el.siblingCount = 11;
      await settled(el);
      expect(numbers(el)).to.deep.equal(atLimit);

      el.siblingCount = 36;
      await settled(el);
      expect(numbers(el)).to.deep.equal(atLimit);
    });

    it('shows a current page outside the range as the nearest page and keeps the property', async () => {
      const el = await fixture<AePagination>(html`
        <ae-pagination current-page="64" total-pages="12" show-first-last></ae-pagination>
      `);
      const current = () => el.shadowRoot!.querySelector('[aria-current="page"]')!;
      expect(current().textContent!.trim()).to.equal('12');
      expect(el.currentPage).to.equal(64);
      expect(named(el, 'Next page').disabled).to.be.true;
      expect(named(el, 'Last page').disabled).to.be.true;
      expect(named(el, 'Previous page').disabled).to.be.false;

      setTimeout(() => named(el, 'Previous page').click());
      const { detail } = await oneEvent(el, 'ae-page-change');
      expect(detail.page).to.equal(11);
      expect(el.currentPage).to.equal(11);

      el.currentPage = -8;
      await settled(el);
      expect(current().textContent!.trim()).to.equal('1');
      expect(named(el, 'Previous page').disabled).to.be.true;
      expect(named(el, 'First page').disabled).to.be.true;
      setTimeout(() => named(el, 'Next page').click());
      expect((await oneEvent(el, 'ae-page-change')).detail.page).to.equal(2);
    });

    it('reads fractions, text and missing numbers as whole numbers', async () => {
      const el = await fixture<AePagination>(html`
        <ae-pagination current-page="6.9" total-pages="30.5" sibling-count="2.7"></ae-pagination>
      `);
      expect(numbers(el)).to.deep.equal(['1', '…', '4', '5', '6', '7', '8', '…', '30']);
      expect(el.shadowRoot!.querySelector('[aria-current="page"]')!.textContent!.trim()).to.equal(
        '6',
      );

      // Text, as a page that copies values from a form or a query string would set it.
      Object.assign(el, { currentPage: '3', totalPages: '9', siblingCount: '1' });
      await settled(el);
      expect(numbers(el)).to.deep.equal(['1', '2', '3', '4', '5', '…', '9']);

      // Not numbers at all: each falls back to its default (page 1 of 1, one sibling).
      for (const value of [Number.NaN, null, undefined, 'many', '', {}, true]) {
        Object.assign(el, { currentPage: value, totalPages: value, siblingCount: value });
        await settled(el);
        expect(numbers(el), String(value)).to.deep.equal(['1']);
      }
      el.setAttribute('total-pages', 'lots');
      el.setAttribute('current-page', 'here');
      el.setAttribute('sibling-count', 'some');
      await settled(el);
      expect(numbers(el)).to.deep.equal(['1']);
      el.removeAttribute('total-pages');
      await settled(el);
      expect(numbers(el)).to.deep.equal(['1']);
    });

    it('draws no page button without pages and enables nothing', async () => {
      const el = await fixture<AePagination>(html`
        <ae-pagination total-pages="0" show-first-last></ae-pagination>
      `);
      expect(numbers(el)).to.deep.equal([]);
      for (const name of ['First page', 'Previous page', 'Next page', 'Last page'])
        expect(named(el, name).disabled, name).to.be.true;

      el.totalPages = -40;
      await settled(el);
      expect(numbers(el)).to.deep.equal([]);
    });

    it('draws a bounded number of buttons whatever the numbers are', async () => {
      const el = await fixture<AePagination>(html`<ae-pagination show-first-last></ae-pagination>`);
      const huge = [3_700_000, 2 ** 31, 2 ** 53, 4e15, 1e300, Number.MAX_VALUE, Infinity];
      const odd = [-Infinity, -(2 ** 40), -1, 0, 0.25, Number.NaN];
      const started = performance.now();
      for (const totalPages of [...huge, ...odd]) {
        for (const siblingCount of [...huge, ...odd]) {
          for (const currentPage of [1, 1_850_000, totalPages, Infinity, -Infinity, Number.NaN]) {
            Object.assign(el, { totalPages, siblingCount, currentPage });
            await settled(el);
            const drawn = el.shadowRoot!.querySelectorAll('li').length;
            // 25 page buttons and gaps, and the four buttons around them.
            expect(drawn, `${totalPages} ${siblingCount} ${currentPage}`).to.be.at.most(29);
            expect(el.shadowRoot!.querySelectorAll('[aria-current="page"]').length).to.equal(
              totalPages >= 1 || Number.isNaN(totalPages) ? 1 : 0,
            );
          }
        }
      }
      // 1,014 updates; the bound is seconds so that a slow machine does not fail it.
      expect(performance.now() - started).to.be.below(20_000);
    }).timeout(30_000);

    it('keeps page numbers exact at the largest total', async () => {
      const el = await fixture<AePagination>(html`<ae-pagination></ae-pagination>`);
      Object.assign(el, { totalPages: 1e300, currentPage: 1e300, siblingCount: 1 });
      await settled(el);
      const last = Number.MAX_SAFE_INTEGER;
      expect(numbers(el)).to.deep.equal([
        '1',
        '…',
        ...[4, 3, 2, 1, 0].map((back) => String(last - back)),
      ]);
      setTimeout(() => named(el, 'Previous page').click());
      expect((await oneEvent(el, 'ae-page-change')).detail.page).to.equal(last - 1);

      el.currentPage = 5_000_000_000;
      await settled(el);
      expect(numbers(el)).to.deep.equal([
        '1',
        '…',
        '4999999999',
        '5000000000',
        '5000000001',
        '…',
        String(last),
      ]);
    });
  });

  describe('keyboard and names', () => {
    const settled = async (el: AePagination): Promise<void> => {
      await el.updateComplete;
      await el.updateComplete;
    };
    /** The buttons Tab stops at, in order, by accessible name. */
    const stops = (el: AePagination): string[] =>
      Array.from(el.shadowRoot!.querySelectorAll('button'))
        .filter((button) => !button.disabled && button.tabIndex === 0)
        .map((button) => button.getAttribute('aria-label')!);

    it('names the navigation and every button', async () => {
      const el = await fixture<AePagination>(html`
        <ae-pagination current-page="4" total-pages="7" show-first-last></ae-pagination>
      `);
      const nav = el.shadowRoot!.querySelector('nav')!;
      expect(nav.getAttribute('role')).to.equal('navigation');
      expect(nav.getAttribute('aria-label')).to.equal('Pagination');
      expect(stops(el)).to.deep.equal([
        'First page',
        'Previous page',
        ...[1, 2, 3, 4, 5, 6, 7].map((page) => `Page ${page}`),
        'Next page',
        'Last page',
      ]);
      const marked = Array.from(el.shadowRoot!.querySelectorAll('[aria-current]'), (button) =>
        button.getAttribute('aria-current'),
      );
      expect(marked.filter((value) => value === 'page')).to.have.length(1);
      expect(marked.filter((value) => value === 'false')).to.have.length(6);
      // A gap is text, not a button.
      el.totalPages = 40;
      await settled(el);
      const gap = el.shadowRoot!.querySelector('[part="ellipsis"]')!;
      expect(gap.tagName).to.equal('SPAN');
      expect(gap.textContent).to.equal('...');
    });

    it('takes the buttons of a disabled end out of the tab order', async () => {
      const el = await fixture<AePagination>(html`
        <ae-pagination current-page="1" total-pages="3" show-first-last></ae-pagination>
      `);
      expect(stops(el)).to.deep.equal(['Page 1', 'Page 2', 'Page 3', 'Next page', 'Last page']);
      el.currentPage = 3;
      await settled(el);
      expect(stops(el)).to.deep.equal([
        'First page',
        'Previous page',
        'Page 1',
        'Page 2',
        'Page 3',
      ]);
    });

    it('keeps the same stops and names when the numbers are out of range', async () => {
      const el = await fixture<AePagination>(html`
        <ae-pagination show-first-last></ae-pagination>
      `);
      Object.assign(el, { currentPage: 9e20, totalPages: 6, siblingCount: 7e12 });
      await settled(el);
      expect(stops(el)).to.deep.equal([
        'First page',
        'Previous page',
        ...[1, 2, 3, 4, 5, 6].map((page) => `Page ${page}`),
      ]);
      expect(el.shadowRoot!.querySelector('[aria-current="page"]')!.textContent!.trim()).to.equal(
        '6',
      );
    });

    it('moves focus to a page button and activates it like a click', async () => {
      const el = await fixture<AePagination>(html`
        <ae-pagination current-page="2" total-pages="5"></ae-pagination>
      `);
      const target = named(el, 'Page 4');
      target.focus();
      expect(el.shadowRoot!.activeElement).to.equal(target);
      // Enter and Space on a native button arrive as a click.
      setTimeout(() => target.click());
      expect((await oneEvent(el, 'ae-page-change')).detail.page).to.equal(4);
      await settled(el);
      // The same button is still there, still focused, and is now the current page.
      expect(el.shadowRoot!.activeElement).to.equal(target);
      expect(target.getAttribute('aria-current')).to.equal('page');

      let again = 0;
      el.addEventListener('ae-page-change', () => (again += 1));
      target.click();
      expect(again).to.equal(0);
    });
  });
});
