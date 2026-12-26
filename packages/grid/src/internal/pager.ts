/**
 * Server slice: the pager, the strip of controls under the rows that moves between pages.
 *
 * It knows nothing about where pages come from: whoever pages rows (the remote layer, for pages
 * a server delivers) gives it a `PagerModel` to show and two actions to call. It draws that model
 * and nothing else, so a second owner of pages can drive the same strip.
 *
 * The grid element is `role="grid"` and may only own rows, so the strip is a cell of a chrome row
 * after the rows (`Chrome.foot`); its controls are native buttons, a select and a number field,
 * reached with Tab after the grid.
 */
import { chromeOf } from './chrome.js';
import type { GridHost } from './contracts.js';
import { h } from './popup.js';

/** What a pager shows. Counts that are not known yet are null. */
export interface PagerModel {
  /** Zero-based. */
  page: number;
  pageSize: number;
  pageCount: number | null;
  rowCount: number | null;
  /** One-based positions of the first and last row of the page in the whole result; 0 when empty. */
  firstRow: number;
  lastRow: number;
  /** The sizes offered; the current size is shown also when it is not among them. */
  pageSizes: number[];
}

export interface PagerActions {
  goTo(page: number): void;
  setSize(size: number): void;
}

export interface Pager {
  /** Show this model; null takes the strip away. */
  sync(model: PagerModel | null): void;
}

/** Height of the strip: a CSS length. */
const FOOT_HEIGHT = 'var(--ae-grid-pager-height, 2.5rem)';

export function createPager(host: GridHost, actions: PagerActions): Pager {
  let root: HTMLElement | null = null;
  let summary: HTMLElement;
  let sizeLabel: HTMLElement;
  let size: HTMLSelectElement;
  let pageLabel: HTMLElement;
  let input: HTMLInputElement;
  let ofLabel: HTMLElement;
  let first: HTMLButtonElement;
  let previous: HTMLButtonElement;
  let next: HTMLButtonElement;
  let last: HTMLButtonElement;
  let shown: PagerModel | null = null;
  let key = '';
  let integers: Intl.NumberFormat | null = null;
  let integersLocale = '\u0000';

  function integer(value: number): string {
    const locale = String((host.element as { locale?: string }).locale ?? '');
    if (!integers || locale !== integersLocale) {
      integersLocale = locale;
      try {
        integers = new Intl.NumberFormat(locale || undefined);
      } catch {
        integers = new Intl.NumberFormat();
      }
    }
    return integers.format(value);
  }

  function button(name: string, to: () => number): HTMLButtonElement {
    const el = h('button', `pager-button pager-${name}`, { type: 'button', part: 'pager-button' });
    el.append(h('span', 'pager-glyph', { 'aria-hidden': 'true' }));
    el.addEventListener('click', () => {
      if (!shown || el.getAttribute('aria-disabled') === 'true') return;
      actions.goTo(to());
    });
    return el;
  }

  function build(): HTMLElement {
    const el = h('div', 'pager', { role: 'group', part: 'pager' });
    summary = h('span', 'pager-summary', { part: 'pager-summary' });
    sizeLabel = h('label', 'pager-size-label');
    size = h('select', 'pager-size', { part: 'pager-size' });
    const sizeText = h('span', 'pager-size-text');
    sizeLabel.append(sizeText, size);
    size.addEventListener('change', () => {
      const value = Number(size.value);
      if (Number.isFinite(value) && value > 0) actions.setSize(value);
    });
    first = button('first', () => 0);
    previous = button('previous', () => (shown as PagerModel).page - 1);
    next = button('next', () => (shown as PagerModel).page + 1);
    last = button('last', () => ((shown as PagerModel).pageCount ?? 1) - 1);
    pageLabel = h('label', 'pager-page-label');
    const pageText = h('span', 'pager-page-text');
    input = h('input', 'pager-page', {
      part: 'pager-page',
      type: 'text',
      inputmode: 'numeric',
      autocomplete: 'off',
      size: '4',
    });
    pageLabel.append(pageText, input);
    ofLabel = h('span', 'pager-of');
    const commit = (): void => {
      if (!shown) return;
      const typed = Number(input.value.trim());
      if (input.value.trim() === '' || !Number.isFinite(typed)) {
        input.value = String(shown.page + 1);
        return;
      }
      const max = shown.pageCount ?? Infinity;
      const to = Math.max(1, Math.min(max, Math.floor(typed))) - 1;
      if (to === shown.page) input.value = String(shown.page + 1);
      else actions.goTo(to);
    };
    input.addEventListener('change', commit);
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        commit();
      } else if (event.key === 'Escape' && shown) {
        input.value = String(shown.page + 1);
      }
    });
    const nav = h('span', 'pager-nav');
    nav.append(first, previous, pageLabel, ofLabel, next, last);
    el.append(summary, sizeLabel, nav);
    return el;
  }

  function enable(el: HTMLButtonElement, on: boolean, label: string): void {
    // Not the `disabled` attribute: a button that is disabled while it has focus drops the focus
    // to the page, and the next press of Tab starts at the top of the document.
    if (on) el.removeAttribute('aria-disabled');
    else el.setAttribute('aria-disabled', 'true');
    el.setAttribute('aria-label', label);
    el.title = label;
  }

  return {
    sync(model) {
      const chrome = chromeOf(host);
      if (!model) {
        if (!shown) return;
        shown = null;
        key = '';
        chrome.setFoot(null);
        root?.remove();
        return;
      }
      if (!root) root = build();
      if (!shown) {
        chrome.foot.append(root);
        chrome.setFoot(FOOT_HEIGHT);
      }
      shown = model;
      const msg = host.msg;
      const locale = String((host.element as { locale?: string }).locale ?? '');
      const next_ = JSON.stringify([model, locale, msg('pagerLabel'), msg('pagerSummary')]);
      if (next_ === key) return;
      key = next_;
      root.setAttribute('aria-label', msg('pagerLabel'));
      summary.textContent =
        model.lastRow === 0
          ? msg('pagerEmpty')
          : model.rowCount === null
            ? msg('pagerSummaryOpen', {
                from: integer(model.firstRow),
                to: integer(model.lastRow),
              })
            : msg('pagerSummary', {
                from: integer(model.firstRow),
                to: integer(model.lastRow),
                total: integer(model.rowCount),
              });
      (sizeLabel.firstChild as HTMLElement).textContent = msg('pagerSize');
      const sizes = new Set(model.pageSizes);
      sizes.add(model.pageSize);
      const wanted = [...sizes].sort((a, b) => a - b);
      if (wanted.join() !== [...size.options].map((option) => option.value).join()) {
        size.replaceChildren(
          ...wanted.map((value) => {
            const option = h('option', '', { value: String(value) }, integer(value));
            return option;
          }),
        );
      }
      size.value = String(model.pageSize);
      (pageLabel.firstChild as HTMLElement).textContent = msg('pagerPage');
      // Not while the user is typing a page number.
      if (input !== (root.getRootNode() as ShadowRoot).activeElement || input.value === '') {
        input.value = String(model.page + 1);
      }
      ofLabel.textContent =
        model.pageCount === null ? '' : msg('pagerOf', { pages: integer(model.pageCount) });
      const back = model.page > 0;
      const more = model.pageCount === null ? model.lastRow > 0 : model.page < model.pageCount - 1;
      enable(first, back, msg('pagerFirst'));
      enable(previous, back, msg('pagerPrevious'));
      enable(next, more, msg('pagerNext'));
      enable(last, more && model.pageCount !== null, msg('pagerLast'));
    },
  };
}
