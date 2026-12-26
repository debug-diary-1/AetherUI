/**
 * The pager, the bar under the rows that shows which page of rows is on display and turns the
 * pages. It knows nothing about where the pages come from: it draws a `PagerState` and reports
 * what the user asked for through `PagerActions`. The pagination layer is its only user, for
 * pages cut from local rows and for pages a server sends alike; a server may not have said yet
 * how many rows there are, and then the counts are `null`.
 *
 * The controls are native: a `select` for the page size, buttons for first, previous, next and
 * last, and a number field for the page. A button that cannot be used is `aria-disabled` and
 * stays focusable, so focus is not lost on the last page.
 */
import { h } from './popup.js';
import type { Msg } from './messages.js';

export interface PagerState {
  /** One-based page on display. */
  page: number;
  /** At least 1; null while the number of rows is unknown. */
  pageCount: number | null;
  /** Rows a page holds; shown as chosen in the size list. */
  pageSize: number;
  /** The size is the number of rows that fit the grid's height. */
  auto: boolean;
  /** Sizes offered, ascending; empty for no size list. */
  sizes: readonly number[];
  /** Whether the size list also offers the size that fits the height. */
  offerAuto: boolean;
  /**
   * Paged rows in all pages (null while unknown), and the one-based numbers of the first and
   * last on this page (0 when the page is empty).
   */
  total: number | null;
  from: number;
  to: number;
}

export interface PagerActions {
  goTo(page: number): void;
  setSize(size: number | 'auto'): void;
}

export interface PagerBar {
  readonly el: HTMLElement;
  update(state: PagerState): void;
}

const STEPS = [
  ['first', 'pagerFirst', '\u00ab'],
  ['previous', 'pagerPrevious', '\u2039'],
  ['next', 'pagerNext', '\u203a'],
  ['last', 'pagerLast', '\u00bb'],
] as const;

export function pagerBar(
  msg: Msg,
  number: (value: number) => string,
  actions: PagerActions,
  id: string,
): PagerBar {
  const el = h('div', 'pager', { part: 'pager', role: 'group', 'aria-label': msg('pagerLabel') });
  let shown: PagerState | null = null;

  const sizeLabel = h('label', 'pager-size-label', { for: `${id}-size` }, msg('pagerPageSize'));
  // Named by itself too: a narrow grid does not show the label, and a label that is not shown
  // names nothing for some readers of the page.
  const size = h('select', 'popup-input pager-size', {
    part: 'pager-size',
    id: `${id}-size`,
    'aria-label': msg('pagerPageSize'),
  });
  const sizeBox = h('span', 'pager-group pager-size-box');
  sizeBox.append(sizeLabel, size);
  size.addEventListener('change', () => {
    const value = size.value === 'auto' ? 'auto' : Number(size.value);
    if (value === 'auto' || (Number.isInteger(value) && value >= 1)) actions.setSize(value);
  });

  // What is on the page, in words; said by the grid's live region when the page turns.
  const status = h('span', 'pager-status', { part: 'pager-status' });

  const buttons = new Map<string, HTMLButtonElement>();
  for (const [name, label, glyph] of STEPS) {
    const button = h('button', 'pager-button', {
      part: 'pager-button',
      type: 'button',
      'data-go': name,
      'aria-label': msg(label),
      title: msg(label),
    });
    button.appendChild(h('span', 'pager-glyph', { 'aria-hidden': 'true' }, glyph));
    button.addEventListener('click', () => {
      if (!shown || button.getAttribute('aria-disabled') === 'true') return;
      const page =
        name === 'first'
          ? 1
          : name === 'previous'
            ? shown.page - 1
            : name === 'next'
              ? shown.page + 1
              : (shown.pageCount ?? shown.page);
      actions.goTo(page);
    });
    buttons.set(name, button);
  }

  const pageLabel = h('label', 'pager-page-label', { for: `${id}-page` }, msg('pagerPage'));
  const page = h('input', 'popup-input pager-page', {
    part: 'pager-page',
    id: `${id}-page`,
    type: 'number',
    inputmode: 'numeric',
    min: '1',
    step: '1',
  });
  const pageOf = h('span', 'pager-of', { id: `${id}-of` });
  page.setAttribute('aria-describedby', `${id}-of`);
  const commit = () => {
    if (!shown) return;
    const wanted = Math.floor(Number(page.value));
    // Not a page: the field shows the page on display again.
    if (page.value.trim() === '' || !Number.isFinite(wanted)) {
      page.value = String(shown.page);
      return;
    }
    const to = Math.min(shown.pageCount ?? Infinity, Math.max(1, wanted));
    // The page on display: nothing turns, and the field says so again.
    if (to === shown.page) page.value = String(shown.page);
    else actions.goTo(to);
  };
  page.addEventListener('change', commit);
  page.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commit();
    } else if (event.key === 'Escape' && shown) {
      // What was typed is given up; the key still reaches the grid.
      page.value = String(shown.page);
    }
  });
  const pageBox = h('span', 'pager-group pager-page-box');
  pageBox.append(pageLabel, page, pageOf);

  const steps = h('span', 'pager-group pager-steps');
  steps.append(
    buttons.get('first') as HTMLElement,
    buttons.get('previous') as HTMLElement,
    pageBox,
    buttons.get('next') as HTMLElement,
    buttons.get('last') as HTMLElement,
  );
  el.append(sizeBox, status, steps);

  let sizeKey = '';
  return {
    el,
    update(state) {
      shown = state;
      const key = `${state.sizes.join()}|${state.offerAuto}`;
      if (key !== sizeKey) {
        sizeKey = key;
        size.replaceChildren();
        if (state.offerAuto) size.appendChild(h('option', '', { value: 'auto' }, msg('pagerAuto')));
        for (const entry of state.sizes) {
          size.appendChild(h('option', '', { value: String(entry) }, number(entry)));
        }
      }
      sizeBox.hidden = state.sizes.length === 0;
      size.value = state.auto ? 'auto' : String(state.pageSize);
      status.textContent =
        state.to === 0
          ? msg('pagerNoRows')
          : state.total === null
            ? msg('pagerRowsOpen', { first: number(state.from), last: number(state.to) })
            : msg('pagerRows', {
                first: number(state.from),
                last: number(state.to),
                total: number(state.total),
              });
      const atStart = state.page <= 1;
      // Of a result of unknown length there may be a next page while this one has rows, and
      // nobody knows the last.
      const atEnd = state.pageCount === null ? state.to === 0 : state.page >= state.pageCount;
      for (const [name, button] of buttons) {
        const off =
          name === 'first' || name === 'previous'
            ? atStart
            : atEnd || (name === 'last' && state.pageCount === null);
        if (off) button.setAttribute('aria-disabled', 'true');
        else button.removeAttribute('aria-disabled');
      }
      if (state.pageCount === null) page.removeAttribute('max');
      else page.max = String(state.pageCount);
      // Not while the user is typing a page number.
      if ((el.getRootNode() as ShadowRoot).activeElement !== page || page.value === '') {
        page.value = String(state.page);
      }
      pageOf.textContent =
        state.pageCount === null ? '' : msg('pagerOf', { pages: number(state.pageCount) });
    },
  };
}
