/**
 * Richer editors: the controls of `richSelect` (a combobox with a virtualized listbox), `date`
 * and `datetime` (a calendar dialog next to the native input), `time`, and numbers with a
 * spinner or percent and currency text. They all work on the editing layer's one `<input>`, and
 * add what else they need to the editor box, so focus, commit on blur, scrolling with the row and
 * the validation message are the editing layer's as for any editor. See INTERNALS.md.
 */
import { announce } from './announce.js';
import { Slicer } from './chunked.js';
import { customEditorWidget } from './component-parts.js';
import type { Col, GridHost } from './contracts.js';
import type { EditorSpec, ParseContext, Parsed } from './edit-spec.js';
import { toIsoDay, toStorable } from './edit-spec.js';
import {
  MAX_MULTIPLE,
  MAX_PROVIDED_OPTIONS,
  choiceValue,
  multipleValue,
  normalizeRichOptions,
  parseRichText,
  richNumberText,
  spin,
  toLocalDateTime,
} from './editors-spec.js';
import type { RichOption } from './editors-spec.js';
import { toEpoch } from './format.js';
import { defaultMsg } from './messages.js';

const OPTION_HEIGHT = 28;
const LIST_ROWS = 8;
const REQUEST_DELAY = 150;
/** Milliseconds one stretch of filtering the choices may take before other tasks get a turn. */
const FILTER_SLICE_MS = 24;
/** Milliseconds a filter pass runs before the list says that it is working. */
const FILTER_NOTE_DELAY = 150;
const DAY = 86_400_000;
const GAP = 2;
const MARGIN = 8;
/** Regions whose week starts on Sunday, for engines without `Intl.Locale` week data. */
const SUNDAY_FIRST = new Set(['US', 'CA', 'MX', 'JP', 'IL', 'BR', 'IN', 'PH', 'TW', 'KR', 'ZA']);

export interface WidgetContext {
  host: GridHost;
  spec: EditorSpec;
  col: Col;
  source: number;
  value: unknown;
  /** The editor box (inside the cell) and the editing layer's input, already set up as text. */
  box: HTMLElement;
  input: HTMLInputElement;
  locale: string | undefined;
  /** Commit the editor as a press elsewhere would; focus returns to the cell. */
  commit(): void;
  /** Components slice: what was typed on the cell to open the editor; null when nothing was. */
  typed?: string | null;
}

export interface EditorWidget {
  /** State of the control, for "was anything changed"; absent when the input's text is it. */
  raw?(): string;
  /** The value to store; absent when the base rules of the editing layer apply. */
  parse?(ctx: ParseContext): Parsed;
  /** Start from what was typed on the cell. False when the editing layer's default applies. */
  seed(text: string): boolean;
  close(): void;
}

let ids = 0;
const topLayer = typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  attributes?: Record<string, string>,
  text?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (attributes)
    for (const name of Object.keys(attributes)) element.setAttribute(name, attributes[name]);
  if (text !== undefined) element.textContent = text;
  return element;
}

function fire(input: HTMLInputElement): void {
  input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
}

/** A popup inside the editor box, drawn in the top layer and placed from the box's rectangle. */
function popup(box: HTMLElement, part: string, attributes: Record<string, string>) {
  const root = el('div', 'editor-popup', { part: `editor-popup ${part}`, ...attributes });
  if (topLayer) root.setAttribute('popover', 'manual');
  let open = false;
  const place = (): void => {
    if (!open || !box.isConnected) return;
    // A paint may have moved the editor to another cell element, which closes a popover.
    if (topLayer && !root.matches(':popover-open')) {
      try {
        root.showPopover();
      } catch {
        return;
      }
    }
    const anchor = box.getBoundingClientRect();
    root.style.minWidth = `${Math.max(anchor.width, 180)}px`;
    const size = root.getBoundingClientRect();
    const rtl = getComputedStyle(box).direction === 'rtl';
    let left = rtl ? anchor.right - size.width : anchor.left;
    left = Math.max(MARGIN, Math.min(left, window.innerWidth - size.width - MARGIN));
    let top = anchor.bottom + GAP;
    if (
      top + size.height > window.innerHeight - MARGIN &&
      anchor.top - GAP - size.height >= MARGIN
    ) {
      top = anchor.top - GAP - size.height;
    }
    root.style.left = `${left}px`;
    root.style.top = `${top}px`;
  };
  // Capturing: any scrolling ancestor moves the cell. Scroll events do not leave a shadow tree,
  // so the grid's own scroll container is heard on the shadow root, the page's on the window.
  const follow = (): void => place();
  let scope: Node | null = null;
  const listen = (): void => {
    if (scope || !box.isConnected) return;
    scope = box.getRootNode();
    scope.addEventListener('scroll', follow, true);
    window.addEventListener('scroll', follow, true);
    window.addEventListener('resize', follow);
  };
  const unlisten = (): void => {
    if (!scope) return;
    scope.removeEventListener('scroll', follow, true);
    window.removeEventListener('scroll', follow, true);
    window.removeEventListener('resize', follow);
    scope = null;
  };
  const reveal = (): void => {
    if (!open) return;
    listen();
    place();
  };
  return {
    el: root,
    get isOpen(): boolean {
      return open;
    },
    remove(): void {
      open = false;
      unlisten();
      root.remove();
    },
    show(): void {
      if (open) return;
      open = true;
      if (!root.isConnected) box.appendChild(root);
      root.hidden = false;
      // The editor box is put into its cell right after the control is set up.
      if (box.isConnected) reveal();
      else queueMicrotask(reveal);
    },
    hide(): void {
      if (!open) return;
      open = false;
      unlisten();
      if (topLayer) {
        try {
          root.hidePopover();
        } catch {
          // Not shown.
        }
      }
      root.hidden = true;
    },
    place,
  };
}

// ---------------------------------------------------------------- numbers

function numberWidget(ctx: WidgetContext): EditorWidget {
  const { input, spec, box } = ctx;
  const extra = spec.extra;
  // The number in the field, whether or not it passes the editor's rules.
  const loose: EditorSpec = { ...spec, min: null, max: null, step: null, required: false };
  const current = (): number => {
    const parsed = parseRichText(loose, input.value, {
      locale: ctx.locale,
      storage: { kind: 'any' },
      oldValue: null,
    });
    return parsed && parsed.ok && typeof parsed.value === 'number' ? parsed.value : NaN;
  };
  // The editor of a percent column works in percent: 0.25 is shown, typed and stepped as 25.
  const percent = !!extra && extra.style === 'percent';
  if (percent) input.value = richNumberText(ctx.value, ctx.locale, true);
  const step = (steps: number): void => {
    input.value = richNumberText(spin(spec, current(), steps), ctx.locale, percent);
    sync();
    fire(input);
  };
  const sync = (): void => {
    if (!extra || !extra.spinner) return;
    const now = current();
    if (now === now) input.setAttribute('aria-valuenow', String(now));
    else input.removeAttribute('aria-valuenow');
    input.setAttribute('aria-valuetext', input.value);
  };
  let buttons: HTMLElement | null = null;
  const onKey = (event: KeyboardEvent): void => {
    if (event.target !== input) return;
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const steps =
      event.key === 'ArrowUp'
        ? 1
        : event.key === 'ArrowDown'
          ? -1
          : event.key === 'PageUp'
            ? 10
            : event.key === 'PageDown'
              ? -10
              : 0;
    if (!steps) return;
    event.preventDefault();
    event.stopPropagation();
    step(steps);
  };
  if (extra && extra.spinner) {
    input.setAttribute('role', 'spinbutton');
    if (spec.min !== null) input.setAttribute('aria-valuemin', String(spec.min));
    if (spec.max !== null) input.setAttribute('aria-valuemax', String(spec.max));
    buttons = el('span', 'editor-spin', { part: 'editor-spin', 'aria-hidden': 'true' });
    for (const steps of [1, -1]) {
      const button = el(
        'button',
        'editor-spin-button',
        { type: 'button', tabindex: '-1', part: 'editor-spin-button' },
        steps > 0 ? '▲' : '▼',
      );
      // The input keeps the focus.
      button.addEventListener('mousedown', (event) => event.preventDefault());
      button.addEventListener('click', () => step(steps));
      buttons.appendChild(button);
    }
    box.insertBefore(buttons, input.nextSibling);
    box.addEventListener('keydown', onKey, true);
    input.addEventListener('input', sync);
    sync();
  }
  return {
    parse: (parse) => parseRichText(spec, input.value, parse) as Parsed,
    seed(text: string): boolean {
      input.value = text;
      sync();
      return true;
    },
    close(): void {
      box.removeEventListener('keydown', onKey, true);
      input.removeEventListener('input', sync);
      buttons?.remove();
      for (const name of [
        'role',
        'aria-valuenow',
        'aria-valuemin',
        'aria-valuemax',
        'aria-valuetext',
      ]) {
        input.removeAttribute(name);
      }
    },
  };
}

// ---------------------------------------------------------------- time

function timeWidget(ctx: WidgetContext): EditorWidget {
  const { input, spec } = ctx;
  const extra = spec.extra;
  input.removeAttribute('maxlength');
  input.type = 'time';
  if (extra && extra.minTime) input.min = extra.minTime;
  if (extra && extra.maxTime) input.max = extra.maxTime;
  const value = typeof ctx.value === 'string' ? ctx.value.trim() : '';
  input.step = value.length > 5 ? '1' : '60';
  input.value = /^\d{2}:\d{2}/.test(value) ? value.slice(0, 8) : '';
  return {
    // A time typed halfway reads as an empty value; it must not pass for "nothing changed".
    raw: () => (input.validity.badInput ? '\u0000' : input.value),
    parse(parse) {
      const msg = parse.msg ?? defaultMsg;
      if (input.validity.badInput) return { ok: false, message: msg('editTime') };
      return parseRichText(spec, input.value, parse) ?? toStorable(input.value, parse.storage);
    },
    seed(text: string): boolean {
      if (!text) input.value = '';
      return true;
    },
    close(): void {
      input.removeAttribute('step');
    },
  };
}

// ---------------------------------------------------------------- dates: the calendar

function firstDayOfWeek(locale: string | undefined): number {
  try {
    const tag = new Intl.Locale(locale || navigator.language || 'en');
    const weeks = tag as unknown as {
      getWeekInfo?: () => { firstDay?: number };
      weekInfo?: { firstDay?: number };
    };
    const info = typeof weeks.getWeekInfo === 'function' ? weeks.getWeekInfo() : weeks.weekInfo;
    // 1 is Monday and 7 is Sunday there; here 0 is Sunday.
    if (info && typeof info.firstDay === 'number') return info.firstDay % 7;
    return SUNDAY_FIRST.has(tag.maximize().region ?? '') ? 0 : 1;
  } catch {
    return 1;
  }
}

function dateFormat(locale: string | undefined, options: Intl.DateTimeFormatOptions) {
  try {
    return new Intl.DateTimeFormat(locale || undefined, { ...options, timeZone: 'UTC' });
  } catch {
    return new Intl.DateTimeFormat(undefined, { ...options, timeZone: 'UTC' });
  }
}

/**
 * The calendar of a `date` or `datetime` editor: a button after the input and a dialog with one
 * month as a grid (the APG date picker dialog). Days are UTC calendar days, as in the editor.
 */
function dateWidget(ctx: WidgetContext, withTime: boolean): EditorWidget {
  const { input, spec, box, host: h } = ctx;
  const msg = h.msg;
  if (withTime) {
    input.type = 'datetime-local';
    if (spec.min !== null) input.min = toLocalDateTime(spec.min).slice(0, 16);
    if (spec.max !== null) input.max = toLocalDateTime(spec.max).slice(0, 16);
    input.value = toLocalDateTime(ctx.value);
  }
  const id = `ae-grid-calendar-${++ids}`;
  const today = Math.floor(Date.now() / DAY) * DAY;
  const minDay = spec.min === null ? -Infinity : Math.floor(spec.min / DAY) * DAY;
  const maxDay = spec.max === null ? Infinity : Math.floor(spec.max / DAY) * DAY;
  const first = firstDayOfWeek(ctx.locale);
  const monthName = dateFormat(ctx.locale, { month: 'long', year: 'numeric' });
  const dayName = dateFormat(ctx.locale, { dateStyle: 'full' });
  const weekdayShort = dateFormat(ctx.locale, { weekday: 'short' });
  const weekdayLong = dateFormat(ctx.locale, { weekday: 'long' });
  /** The day that has the focus inside the dialog. */
  let cursor = today;
  let built = false;

  const button = el('button', 'editor-picker-button', {
    type: 'button',
    tabindex: '-1',
    part: 'editor-calendar-button',
    'aria-label': msg('calendarOpen'),
    'aria-haspopup': 'dialog',
    'aria-expanded': 'false',
  });
  button.addEventListener('mousedown', (event) => event.preventDefault());
  button.addEventListener('click', () => (dialog.isOpen ? shut(true) : show()));
  box.insertBefore(button, input.nextSibling);

  const dialog = popup(box, 'editor-calendar', {
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': msg('calendarLabel'),
  });
  const previous = el(
    'button',
    'calendar-nav',
    { type: 'button', part: 'calendar-nav', 'aria-label': msg('calendarPrevious') },
    '‹',
  );
  const next = el(
    'button',
    'calendar-nav',
    { type: 'button', part: 'calendar-nav', 'aria-label': msg('calendarNext') },
    '›',
  );
  const heading = el('div', 'calendar-title', {
    id: `${id}-title`,
    part: 'calendar-title',
    'aria-live': 'polite',
  });
  const table = el('table', 'calendar-grid', { role: 'grid', 'aria-labelledby': `${id}-title` });
  const cells: HTMLTableCellElement[] = [];

  const selectedDay = (): number => {
    const epoch = toEpoch(input.value ? `${input.value.slice(0, 10)}T00:00:00Z` : null);
    return epoch === epoch ? epoch : NaN;
  };
  const clamp = (day: number): number => Math.min(maxDay, Math.max(minDay, day));

  function build(): void {
    built = true;
    const head = el('div', 'calendar-head');
    head.append(previous, heading, next);
    const headRow = el('tr', '');
    for (let i = 0; i < 7; i++) {
      // 1970-01-04 was a Sunday.
      const sample = (3 + first + i) * DAY;
      headRow.appendChild(
        el(
          'th',
          '',
          { scope: 'col', abbr: weekdayLong.format(sample) },
          weekdayShort.format(sample),
        ),
      );
    }
    const thead = el('thead', '');
    thead.appendChild(headRow);
    const body = el('tbody', '');
    for (let week = 0; week < 6; week++) {
      const row = el('tr', '');
      for (let i = 0; i < 7; i++) {
        const cell = el('td', 'calendar-day', { part: 'calendar-day', tabindex: '-1' });
        cells.push(cell);
        row.appendChild(cell);
      }
      body.appendChild(row);
    }
    table.append(thead, body);
    dialog.el.append(head, table);
    previous.addEventListener('click', () => move(addMonths(cursor, -1), false));
    next.addEventListener('click', () => move(addMonths(cursor, 1), false));
    table.addEventListener('click', (event) => {
      const cell = (event.target as Element).closest('td');
      const day = cell ? Number(cell.getAttribute('data-day')) : NaN;
      if (day === day && cell && cell.getAttribute('aria-disabled') !== 'true') choose(day);
    });
    dialog.el.addEventListener('keydown', onDialogKey);
    // Presses inside the dialog must not take the focus away from it.
    dialog.el.addEventListener('mousedown', (event) => {
      if ((event.target as Element).closest('td, button') === null) event.preventDefault();
    });
  }

  function addMonths(day: number, months: number): number {
    const date = new Date(day);
    const total = date.getUTCFullYear() * 12 + date.getUTCMonth() + months;
    const year = Math.floor(total / 12);
    const month = total - year * 12;
    const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    return Date.UTC(year, month, Math.min(date.getUTCDate(), last));
  }

  function draw(): void {
    const date = new Date(cursor);
    const month = date.getUTCMonth();
    const start = Date.UTC(date.getUTCFullYear(), month, 1);
    const lead = (new Date(start).getUTCDay() - first + 7) % 7;
    const chosen = selectedDay();
    heading.textContent = monthName.format(start);
    for (let i = 0; i < 42; i++) {
      const day = start + (i - lead) * DAY;
      const cell = cells[i];
      const inMonth = new Date(day).getUTCMonth() === month;
      cell.textContent = String(new Date(day).getUTCDate());
      cell.setAttribute('data-day', String(day));
      cell.setAttribute('aria-label', dayName.format(day));
      cell.setAttribute('aria-selected', day === chosen ? 'true' : 'false');
      cell.tabIndex = day === cursor ? 0 : -1;
      cell.classList.toggle('outside', !inMonth);
      if (day < minDay || day > maxDay) cell.setAttribute('aria-disabled', 'true');
      else cell.removeAttribute('aria-disabled');
      if (day === today) cell.setAttribute('aria-current', 'date');
      else cell.removeAttribute('aria-current');
    }
    dialog.place();
  }

  function move(day: number, focus: boolean): void {
    cursor = clamp(day);
    draw();
    if (focus) cells.find((cell) => cell.tabIndex === 0)?.focus({ preventScroll: true });
  }

  function show(): void {
    if (!built) build();
    const chosen = selectedDay();
    cursor = clamp(chosen === chosen ? chosen : today);
    dialog.show();
    button.setAttribute('aria-expanded', 'true');
    move(cursor, true);
  }

  function shut(focus: boolean): void {
    if (!dialog.isOpen) return;
    dialog.hide();
    button.setAttribute('aria-expanded', 'false');
    if (focus) input.focus({ preventScroll: true });
  }

  function choose(day: number): void {
    const iso = toIsoDay(day);
    const time = withTime ? input.value.slice(10) || 'T00:00' : '';
    input.value = iso + time;
    fire(input);
    shut(true);
    announce(dayName.format(day));
  }

  function onDialogKey(event: KeyboardEvent): void {
    // Nothing typed in the dialog is the editor's or the grid's.
    event.stopPropagation();
    const onDay = (event.target as Element).tagName === 'TD';
    const forward = getComputedStyle(box).direction === 'rtl' ? -1 : 1;
    let day = cursor;
    switch (event.key) {
      case 'Escape':
        event.preventDefault();
        shut(true);
        return;
      case 'Tab': {
        // The dialog is modal: Tab cycles through its three stops.
        event.preventDefault();
        const stops: HTMLElement[] = [
          previous,
          next,
          cells.find((cell) => cell.tabIndex === 0) as HTMLElement,
        ];
        const at = stops.indexOf(event.target as HTMLElement);
        stops[(at + (event.shiftKey ? -1 : 1) + stops.length) % stops.length].focus();
        return;
      }
      case 'Enter':
      case ' ':
        if (!onDay) return;
        event.preventDefault();
        if (cursor >= minDay && cursor <= maxDay) choose(cursor);
        return;
      case 'ArrowLeft':
        day -= forward * DAY;
        break;
      case 'ArrowRight':
        day += forward * DAY;
        break;
      case 'ArrowUp':
        day -= 7 * DAY;
        break;
      case 'ArrowDown':
        day += 7 * DAY;
        break;
      case 'Home':
        day -= ((new Date(day).getUTCDay() - first + 7) % 7) * DAY;
        break;
      case 'End':
        day += (6 - ((new Date(day).getUTCDay() - first + 7) % 7)) * DAY;
        break;
      case 'PageUp':
        day = addMonths(day, event.shiftKey ? -12 : -1);
        break;
      case 'PageDown':
        day = addMonths(day, event.shiftKey ? 12 : 1);
        break;
      default:
        return;
    }
    if (!onDay) return;
    event.preventDefault();
    move(day, true);
  }

  const onKey = (event: KeyboardEvent): void => {
    if (event.target !== input) return;
    if ((event.key === 'ArrowDown' && event.altKey) || event.key === 'F4') {
      event.preventDefault();
      event.stopPropagation();
      show();
    }
  };
  box.addEventListener('keydown', onKey, true);

  const widget: EditorWidget = {
    seed(text: string): boolean {
      if (!withTime) return false;
      if (!text) input.value = '';
      return true;
    },
    close(): void {
      box.removeEventListener('keydown', onKey, true);
      dialog.remove();
      button.remove();
    },
  };
  if (withTime) {
    widget.raw = () => (input.validity.badInput ? '\u0000' : input.value);
    widget.parse = (parse) => {
      const text = parse.msg ?? defaultMsg;
      if (input.validity.badInput) return { ok: false, message: text('editDateIncomplete') };
      return parseRichText(spec, input.value, parse) ?? toStorable(input.value, parse.storage);
    };
  }
  return widget;
}

// ---------------------------------------------------------------- richSelect: the combobox

/** The combobox that waits for an answer to its options request, per grid element. */
const waiting = new WeakMap<HTMLElement, { id: string; take(options: RichOption[]): void }>();

/** `grid.provideEditorOptions()`: hand the choices to the editor that asked for them. */
export function provideOptions(
  element: HTMLElement,
  requestId: unknown,
  options: unknown,
): boolean {
  const pending = waiting.get(element);
  if (!pending || pending.id !== requestId) return false;
  pending.take(
    normalizeRichOptions(options, 'provideEditorOptions() options', MAX_PROVIDED_OPTIONS),
  );
  return true;
}

function richSelectWidget(ctx: WidgetContext): EditorWidget {
  const { input, spec, box, host: h, col } = ctx;
  const extra = spec.extra as NonNullable<EditorSpec['extra']>;
  const msg = h.msg;
  const id = `ae-grid-combo-${++ids}`;
  const multiple = extra.multiple;
  let options: readonly RichOption[] = extra.rich;
  /** What the list shows: an option index, or -1 - index for the heading of that option's group. */
  let rows: Int32Array = new Int32Array(0);
  let matches = 0;
  /** Row of the active option, -1 for none. */
  let active = -1;
  /** The filter pass that has not reached the last choice yet. */
  let search: object | null = null;
  /** The choices `rows` points into. */
  let listed: readonly RichOption[] = options;
  /** A pass has been running for `FILTER_NOTE_DELAY`: the list says so. */
  let slow = false;
  let slowTimer = 0;
  /** The arrow key that opened the list (1 down, -1 up): its first or last choice is active. */
  let arrow = 0;
  /** Single: the chosen option, or null while the text is free. */
  let chosen: RichOption | null = null;
  /** Multiple: the chosen values and their labels, in the order they were chosen. */
  const picked: Array<{ value: unknown; label: string }> = [];
  /** The text in the field was typed (it filters), not put there from the cell's value. */
  let typed = false;
  let requestTimer = 0;
  let requests = 0;
  let loading = false;
  const rendered = new Map<number, HTMLElement>();
  const spare: HTMLElement[] = [];

  const list = popup(box, 'editor-listbox-popup', {});
  const listbox = el('div', 'editor-list', {
    role: 'listbox',
    id: `${id}-list`,
    part: 'editor-listbox',
    'aria-label': col.header || col.id,
    tabindex: '-1',
  });
  if (multiple) listbox.setAttribute('aria-multiselectable', 'true');
  const sizer = el('div', 'editor-list-size', { role: 'presentation' });
  listbox.appendChild(sizer);
  const status = el('div', 'editor-list-status', { part: 'editor-list-status' });
  list.el.append(listbox, status);
  const chips = multiple
    ? el('span', 'editor-chips', { part: 'editor-chips', id: `${id}-chips` })
    : null;

  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-expanded', 'false');
  input.setAttribute('aria-controls', `${id}-list`);
  input.setAttribute('aria-haspopup', 'listbox');
  input.maxLength = 1000;

  const labelOf = (value: unknown): string => {
    for (const option of options) if (Object.is(option.value, value)) return option.label;
    return value === null || value === undefined ? '' : String(value);
  };

  // ---- initial state
  if (multiple) {
    const values = Array.isArray(ctx.value)
      ? ctx.value
      : ctx.value === null || ctx.value === undefined || ctx.value === ''
        ? []
        : [ctx.value];
    for (const value of values.slice(0, MAX_MULTIPLE))
      picked.push({ value, label: labelOf(value) });
    input.value = '';
    box.insertBefore(chips as HTMLElement, input);
    input.setAttribute('aria-describedby', `${id}-chips`);
    drawChips();
  } else {
    chosen = options.find((option) => Object.is(option.value, ctx.value)) ?? null;
    input.value = chosen ? chosen.label : labelOf(ctx.value);
  }
  const initial = state();

  function state(): string {
    if (multiple) return `${JSON.stringify(picked.map((entry) => entry.value))}|${input.value}`;
    return chosen ? `o${JSON.stringify(chosen.value)}` : `t${input.value}`;
  }

  /** The spec with the choices the list holds now (they may have come from the page). */
  const current = (): EditorSpec => ({ ...spec, extra: { ...extra, rich: options } });
  /** True while this widget reports a change it made itself; that is not typing. */
  let firing = false;
  const changed = (): void => {
    firing = true;
    try {
      fire(input);
    } finally {
      firing = false;
    }
  };

  function drawChips(): void {
    if (!chips) return;
    chips.replaceChildren(
      ...picked.map((entry) => el('span', 'editor-chip', { part: 'editor-chip' }, entry.label)),
    );
    list.place();
  }

  // ---- the list
  /** Take the rendered options away: the rows they stand for are no longer what the list holds. */
  function clearRendered(): void {
    for (const [row, element] of rendered) {
      rendered.delete(row);
      element.remove();
      spare.push(element);
    }
  }

  /** The first (`dir` 1) or last (-1) row that is an option, -1 without one. */
  function edgeRow(dir: number): number {
    let row = dir > 0 ? 0 : rows.length - 1;
    while (row >= 0 && row < rows.length && rows[row] < 0) row += dir;
    return row >= 0 && row < rows.length ? row : -1;
  }

  /** A list opened with an arrow key has an active choice: the chosen one, else the edge. */
  function land(): void {
    if (active < 0 && arrow !== 0) active = edgeRow(arrow);
  }

  /** Put new rows into the list: nothing of the old ones stays. */
  function setRows(next: Int32Array, from: readonly RichOption[], count: number): void {
    rows = next;
    listed = from;
    matches = count;
    active = -1;
    sizer.style.height = `${rows.length * OPTION_HEIGHT}px`;
    listbox.scrollTop = 0;
    clearRendered();
  }

  /** A pass is over, finished or given up: the list is not working any more. */
  function endSearch(): void {
    search = null;
    slow = false;
    clearTimeout(slowTimer);
    slowTimer = 0;
    listbox.removeAttribute('aria-busy');
  }

  /**
   * Fill `rows` with the choices whose label contains the text, the whole label: also what
   * stands behind the part of a long label that the list shows.
   *
   * The pass runs in stretches of `FILTER_SLICE_MS`. A list that is done within the first one,
   * which is every list but a very large one or one with very long labels, is filtered before
   * this returns. Otherwise the list keeps the choices it had, marked `aria-busy` and without an
   * active choice (the arrow keys wait), until the pass has reached the last choice: a count or
   * an active choice is never one of half the choices. After `FILTER_NOTE_DELAY` it says
   * "Loading…". `then` runs when the rows are there, and a newer call ends an older pass.
   */
  function filter(query: string, then?: () => void): void {
    const needle = query.trim().toLowerCase();
    const job = {};
    search = job;
    active = -1;
    // Rows of other choices (an answer of the page replaced them) cannot stay.
    if (listed !== options) setRows(new Int32Array(0), options, 0);
    const pass = fillRows(job, needle, then);
    // Still looking: `whenIdle()` resolves when the choices are there.
    if (search === job) h.idleAfter(pass);
  }

  async function fillRows(job: object, needle: string, then?: () => void): Promise<void> {
    const slicer = new Slicer(undefined, FILTER_SLICE_MS);
    const from = options;
    const out: number[] = [];
    // Options the page filtered already (an answered request) are shown as they came.
    const all = needle === '' || extra.asyncOptions;
    let group = '';
    let found = 0;
    let exact = -1;
    let waited = false;
    for (let i = 0; i < from.length; i++) {
      if ((i & 127) === 127 && slicer.due) {
        waited = true;
        listbox.setAttribute('aria-busy', 'true');
        slowTimer ||= window.setTimeout(() => {
          slow = true;
          if (list.isOpen) draw();
        }, FILTER_NOTE_DELAY);
        await slicer.pause();
        if (search !== job) return;
      }
      const option = from[i];
      if (needle !== '' && exact < 0 && option.lower === needle) exact = i;
      if (
        !all &&
        option.lower.indexOf(needle) < 0 &&
        (option.whole === '' || option.whole.toLowerCase().indexOf(needle) < 0)
      ) {
        continue;
      }
      if (option.group !== group) {
        group = option.group;
        if (group) out.push(-1 - i);
      }
      out.push(i);
      found++;
    }
    endSearch();
    setRows(Int32Array.from(out), from, found);
    if (needle !== '' && found > 0) {
      // The first match is active, so Enter takes it; an exact label wins.
      active = exact >= 0 ? rows.indexOf(exact) : edgeRow(1);
      if (extra.allowCustom && exact < 0) active = -1;
    }
    if (then) then();
    if (waited && list.isOpen) {
      // The callers drew the list as it was; this is the one they asked for.
      reveal();
      draw();
    }
  }

  function isPicked(value: unknown): boolean {
    return multiple
      ? picked.some((entry) => Object.is(entry.value, value))
      : !!chosen && Object.is(chosen.value, value);
  }

  /** Bring the rendered options in line with the scroll position: a dozen elements at most. */
  function draw(): void {
    const empty = rows.length === 0;
    // "No matches" is said of a pass that is over, never of one that is still looking.
    const note =
      loading || slow ? msg('editorLoading') : empty && !search ? msg('editorNoMatches') : '';
    listbox.hidden = empty;
    status.hidden = note === '';
    if (status.textContent !== note) {
      status.textContent = note;
      if (note) announce(note);
    }
    if (empty) {
      input.removeAttribute('aria-activedescendant');
      list.place();
      return;
    }
    const height = Math.min(LIST_ROWS, rows.length) * OPTION_HEIGHT;
    listbox.style.height = `${height}px`;
    const from = Math.max(0, Math.floor(listbox.scrollTop / OPTION_HEIGHT) - 1);
    const to = Math.min(rows.length - 1, from + LIST_ROWS + 2);
    for (const [row, element] of rendered) {
      if (row >= from && row <= to) continue;
      rendered.delete(row);
      element.remove();
      spare.push(element);
    }
    for (let row = from; row <= to; row++) {
      let element = rendered.get(row);
      if (!element) {
        element = spare.pop() ?? el('div', '');
        rendered.set(row, element);
        fill(element, row);
        sizer.appendChild(element);
      }
      const entry = rows[row];
      if (entry >= 0) {
        // One choice: the selected option is the active one, as a combobox's listbox has it,
        // so that the choice the arrow keys are on is announced. Several: the options that
        // are selected are the chosen ones, and the active one is `aria-activedescendant`.
        const taken = isPicked(options[entry].value);
        const selected = multiple ? taken : row === active;
        if (element.getAttribute('aria-selected') !== String(selected)) {
          element.setAttribute('aria-selected', String(selected));
        }
        // The check mark of a choice that is taken.
        element.toggleAttribute('data-chosen', taken);
        element.classList.toggle('active', row === active);
      }
    }
    const current = active >= 0 ? rendered.get(active) : undefined;
    if (current) input.setAttribute('aria-activedescendant', current.id);
    else input.removeAttribute('aria-activedescendant');
    list.place();
  }

  function fill(element: HTMLElement, row: number): void {
    const entry = rows[row];
    element.style.top = `${row * OPTION_HEIGHT}px`;
    element.removeAttribute('data-tone');
    element.removeAttribute('aria-selected');
    element.removeAttribute('aria-posinset');
    element.removeAttribute('aria-setsize');
    element.removeAttribute('aria-description');
    element.removeAttribute('data-chosen');
    if (entry < 0) {
      element.className = 'editor-group';
      element.setAttribute('role', 'presentation');
      element.setAttribute('part', 'editor-option-group');
      element.removeAttribute('id');
      element.textContent = options[-1 - entry].group;
      return;
    }
    const option = options[entry];
    element.className = 'editor-option';
    element.setAttribute('role', 'option');
    element.setAttribute('part', 'editor-option');
    element.id = `${id}-o${row}`;
    element.setAttribute('data-row', String(row));
    // Positions among the options, without the group headings.
    element.setAttribute('aria-setsize', String(matches));
    let position = row + 1;
    if (option.group || rows[0] < 0) {
      position = 0;
      for (let i = 0; i <= row; i++) if (rows[i] >= 0) position++;
    }
    element.setAttribute('aria-posinset', String(position));
    if (option.tone) element.setAttribute('data-tone', option.tone);
    // The name is what the row shows, in the order it shows it: the label, then the second
    // text. (The space is for the name; a flex container does not draw it.) The heading the
    // choice is listed under stands elsewhere, so it is the option's description.
    if (option.group) element.setAttribute('aria-description', option.group);
    const label = el('span', 'editor-option-label', {}, option.label);
    if (option.description) {
      element.replaceChildren(
        label,
        ' ',
        el('span', 'editor-option-description', {}, option.description),
      );
    } else {
      element.replaceChildren(label);
    }
  }

  function reveal(): void {
    if (active < 0) return;
    const top = active * OPTION_HEIGHT;
    const height = Math.min(LIST_ROWS, rows.length) * OPTION_HEIGHT;
    if (top < listbox.scrollTop) listbox.scrollTop = top;
    else if (top + OPTION_HEIGHT > listbox.scrollTop + height) {
      listbox.scrollTop = top + OPTION_HEIGHT - height;
    }
  }

  /** Open the list; `move` is the arrow key that asked (1 down, -1 up), 0 for none. */
  function show(move = 0): void {
    if (list.isOpen) return;
    arrow = move;
    filter(typed ? input.value : '', () => {
      if (chosen) active = rows.indexOf(options.indexOf(chosen));
      land();
    });
    list.show();
    input.setAttribute('aria-expanded', 'true');
    reveal();
    draw();
    request();
  }

  function shut(): void {
    if (!list.isOpen) return;
    arrow = 0;
    list.hide();
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }

  function step(delta: number): void {
    // Not on choices that are about to be replaced.
    if (rows.length === 0 || search) return;
    const last = rows.length - 1;
    const dir = delta > 0 ? 1 : -1;
    const from = active < 0 ? (dir > 0 ? 0 : last) : Math.max(0, Math.min(last, active + delta));
    // Group headings are not options: go on past one, or back when it is the last row.
    let row = from;
    while (row >= 0 && row <= last && rows[row] < 0) row += dir;
    if (row < 0 || row > last) {
      row = from;
      while (row >= 0 && row <= last && rows[row] < 0) row -= dir;
    }
    if (row < 0 || row > last) return;
    active = row;
    reveal();
    draw();
  }

  /** Take the option of a row. Returns whether the editor may commit now (single choice). */
  function take(row: number): boolean {
    const option = options[rows[row]];
    if (!option) return false;
    if (!multiple) {
      chosen = option;
      input.value = option.label;
      typed = false;
      shut();
      changed();
      return true;
    }
    const at = picked.findIndex((entry) => Object.is(entry.value, option.value));
    if (at >= 0) {
      picked.splice(at, 1);
      announce(msg('editorRemoved', { label: option.label }));
    } else if (picked.length < MAX_MULTIPLE) {
      picked.push({ value: option.value, label: option.label });
      announce(msg('editorChosen', { label: option.label }));
    }
    drawChips();
    if (input.value !== '') {
      input.value = '';
      filter('');
    }
    draw();
    changed();
    return false;
  }

  // ---- options the page provides
  function request(): void {
    if (!extra.asyncOptions) return;
    clearTimeout(requestTimer);
    loading = true;
    draw();
    const query = typed ? input.value : '';
    requestTimer = window.setTimeout(() => {
      const requestId = `${id}-${++requests}`;
      waiting.set(h.element, {
        id: requestId,
        take(provided) {
          loading = false;
          options = provided;
          filter(typed ? input.value : '', land);
          draw();
          announce(
            msg(
              'editorOptions',
              { count: provided.length.toLocaleString(h.locale) },
              provided.length,
            ),
          );
        },
      });
      h.emit('ae-grid-editor-options-request', {
        requestId,
        columnId: col.id,
        rowId: h.source.rowId(ctx.source),
        query: query.slice(0, 200),
      });
    }, REQUEST_DELAY);
  }

  // ---- input
  const onInput = (): void => {
    if (firing) return;
    typed = true;
    arrow = 0;
    if (!multiple && chosen && input.value !== chosen.label) chosen = null;
    if (!list.isOpen) {
      list.show();
      input.setAttribute('aria-expanded', 'true');
    }
    filter(input.value);
    draw();
    request();
  };

  const onKey = (event: KeyboardEvent): void => {
    if (event.target !== input || event.isComposing) return;
    const stop = (): void => {
      event.preventDefault();
      event.stopPropagation();
    };
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp':
        stop();
        if (event.altKey && event.key === 'ArrowUp') shut();
        // Alt+ArrowDown only opens the list; a plain arrow also goes to a choice: the chosen
        // one, else the first (ArrowDown) or the last (ArrowUp).
        else if (!list.isOpen) show(event.altKey ? 0 : event.key === 'ArrowDown' ? 1 : -1);
        else step(event.key === 'ArrowDown' ? 1 : -1);
        return;
      case 'PageDown':
      case 'PageUp':
        if (!list.isOpen) return;
        stop();
        step(event.key === 'PageDown' ? LIST_ROWS : -LIST_ROWS);
        return;
      case 'Escape':
        // The first Escape closes the list; the next one is the editor's (discard).
        if (!list.isOpen) return;
        stop();
        shut();
        return;
      case 'Enter':
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        if (list.isOpen && active >= 0) {
          // Single: the choice is made and the same key commits the editor. Multiple: toggled.
          if (!take(active)) stop();
          return;
        }
        if (multiple && input.value.trim() !== '') {
          stop();
          addCustom();
        }
        return;
      case 'Tab':
        if (!multiple && list.isOpen && active >= 0 && input.value !== '') take(active);
        return;
      case 'Backspace':
        if (multiple && input.value === '' && picked.length > 0) {
          stop();
          const removed = picked.pop() as { label: string };
          announce(msg('editorRemoved', { label: removed.label }));
          drawChips();
          draw();
          changed();
        }
        return;
      default:
    }
  };

  function addCustom(): void {
    const value = choiceValue(current(), input.value, input.value.trim());
    if (value === undefined) {
      announce(msg('editNotAChoice'));
      return;
    }
    if (!picked.some((entry) => Object.is(entry.value, value)) && picked.length < MAX_MULTIPLE) {
      const label = labelOf(value);
      picked.push({ value, label });
      announce(msg('editorChosen', { label }));
    }
    input.value = '';
    filter('');
    drawChips();
    draw();
    changed();
  }

  const onListDown = (event: Event): void => {
    // The input keeps the focus while the list is pressed or its scrollbar dragged.
    event.preventDefault();
  };
  const onListClick = (event: Event): void => {
    const option = (event.target as Element).closest('[role="option"]');
    if (!option) return;
    if (take(Number(option.getAttribute('data-row')))) ctx.commit();
  };
  const onScroll = (): void => draw();

  box.addEventListener('keydown', onKey, true);
  input.addEventListener('input', onInput);
  list.el.addEventListener('mousedown', onListDown);
  listbox.addEventListener('click', onListClick);
  listbox.addEventListener('scroll', onScroll);

  return {
    raw: () => (state() === initial ? '' : state()),
    parse(parse): Parsed {
      const text = parse.msg ?? defaultMsg;
      if (multiple) {
        const values = picked.map((entry) => entry.value);
        // Text still in the field is one more value.
        if (input.value.trim() !== '') {
          const value = choiceValue(current(), input.value, input.value.trim());
          if (value === undefined) return { ok: false, message: text('editNotAChoice') };
          if (!values.some((v) => Object.is(v, value))) values.push(value);
        }
        return multipleValue(spec, values, parse);
      }
      if (chosen) return toStorable(chosen.value, parse.storage, text);
      const typed = input.value.trim();
      if (typed === '') {
        return spec.required
          ? { ok: false, message: text('editRequired') }
          : toStorable(null, parse.storage, text);
      }
      const value = choiceValue(current(), typed, typed);
      return value === undefined
        ? { ok: false, message: text('editNotAChoice') }
        : toStorable(value, parse.storage, text);
    },
    seed(text: string): boolean {
      chosen = null;
      input.value = text;
      typed = true;
      if (text) {
        list.show();
        input.setAttribute('aria-expanded', 'true');
        filter(text);
        draw();
        request();
      }
      return true;
    },
    close(): void {
      clearTimeout(requestTimer);
      endSearch();
      if (waiting.get(h.element)?.id.startsWith(`${id}-`)) waiting.delete(h.element);
      box.removeEventListener('keydown', onKey, true);
      input.removeEventListener('input', onInput);
      list.remove();
      chips?.remove();
      for (const name of [
        'role',
        'aria-autocomplete',
        'aria-expanded',
        'aria-controls',
        'aria-haspopup',
        'aria-activedescendant',
        'aria-describedby',
      ]) {
        input.removeAttribute(name);
      }
    },
  };
}

/** The control of a richer editor, set up on the editing layer's input; null for a base editor. */
export function openWidget(ctx: WidgetContext): EditorWidget | null {
  // Components slice: a registered editor, when the page allows it; else the control below.
  const custom = customEditorWidget(ctx);
  if (custom) return custom;
  switch (ctx.spec.extra ? ctx.spec.extra.widget : null) {
    case 'number':
      return numberWidget(ctx);
    case 'richSelect':
      return richSelectWidget(ctx);
    case 'date':
      return dateWidget(ctx, false);
    case 'datetime':
      return dateWidget(ctx, true);
    case 'time':
      return timeWidget(ctx);
    default:
      return null;
  }
}
