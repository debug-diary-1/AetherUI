/**
 * Cell renderers: draws what `cell-spec.ts` describes. One small widget per cell element, kept
 * with the element and updated in place when the row is recycled, so scrolling creates no nodes.
 * The value of the cell is untouched: copy, export, sorting, filtering and tooltips read it as
 * for a text cell. See INTERNALS.md.
 */
import type { AeGridConditionalTone } from '../types.js';
import type { CellSpec } from './cell-spec.js';
import type { SparkData } from './cell-spec.js';
import { fillTemplate, safeHref, safeImageSrc, sparkPath, sparkPoints } from './cell-spec.js';
import type { CellRef, CellWidget, Col, GridHost } from './contracts.js';
import { ROW_DATA } from './contracts.js';
import {
  SPARK_NEGATIVE,
  createSparkPoints,
  sparkDots,
  sparkGeometry,
  sparkKinds,
} from './spark.js';
import { warn } from './warn.js';

const SVG = 'http://www.w3.org/2000/svg';
const SPARK_WIDTH = 100;
const SPARK_HEIGHT = 24;

/** What a host-registered renderer is given. It fills `element`; it must not keep it. */
export interface CustomCellContext {
  /** An element inside the cell, reused from row to row: set its content, do not replace it. */
  element: HTMLElement;
  value: unknown;
  /** The value as the grid would show it. */
  text: string;
  rowId: string | number;
  columnId: string;
}
export type CustomCellRenderer = (context: CustomCellContext) => void;

/** The stars a rating fills: the value rounded and held to the scale. */
const ratingStars = (value: number, max: number): number =>
  Math.min(max, Math.max(0, Math.round(value)));

const registry = new Map<string, CustomCellRenderer>();
const MAX_RENDERERS = 200;

/** `AeGrid.registerCellRenderer()`: code, not data. A second registration replaces the first. */
export function registerRenderer(name: unknown, render: unknown): boolean {
  if (typeof name !== 'string' || name === '' || name.length > 100) {
    warn('registerCellRenderer(): the name must be a string of 1 to 100 characters');
    return false;
  }
  if (render === null || render === undefined) return registry.delete(name);
  if (typeof render !== 'function') {
    warn(`registerCellRenderer(): the renderer "${name}" must be a function`);
    return false;
  }
  if (!registry.has(name) && registry.size >= MAX_RENDERERS) {
    warn(`registerCellRenderer(): no more than ${MAX_RENDERERS} renderers can be registered`);
    return false;
  }
  registry.set(name, render as CustomCellRenderer);
  return true;
}

interface WidgetRec {
  spec: CellSpec;
  root: HTMLElement | SVGSVGElement;
  /** Inner nodes that change with the value. */
  bar?: HTMLElement;
  label?: HTMLElement;
  path?: SVGPathElement;
  /** Sparkline, charts slice: the axis line, the negative bars or dots, the marked points. */
  axisPath?: SVGPathElement;
  negative?: SVGPathElement;
  marks?: SVGPathElement;
  /** Sparkline, charts slice: the numbers on display, for the tooltip of a point. */
  values?: number[];
  /** Sparkline, charts slice: the points with their x, and their names once someone asked. */
  data?: SparkData;
  names?: string[] | null;
  /** What the widget shows now, so that an unchanged cell costs one comparison. */
  key: string;
}

export interface CellsPart {
  connect(host: GridHost): void;
  disconnect(): void;
  keydown(event: KeyboardEvent, active: CellRef | null): boolean;
  /** Charts slice: the tooltip of a sparkline point goes when its cell moved or changed. */
  afterPaint(): void;
  /** Whether `cell: { kind: 'custom' }` may run registered renderers. */
  custom: boolean;
  /**
   * The text a cell displays (`GridHost.displayText`): `text` unless the column has a renderer
   * whose widget shows the value, then the widget's text or, for one without text, its name.
   */
  label(sourceIndex: number, col: Col, text: string): string;
}

/**
 * Whether the text of a cell is all it shows: no renderer, or one whose widget shows the
 * formatted value (the `default` branch of `label()` below: badge, progress, custom). The text
 * of such a cell depends on its value alone, which lets find remember it per value.
 */
export function showsItsText(col: Col): boolean {
  const spec = col.cell;
  if (!spec) return true;
  switch (spec.kind) {
    case 'link':
    case 'rating':
    case 'boolean':
    case 'image':
    case 'sparkline':
    case 'button':
      return false;
    default:
      return true;
  }
}

export function createCells(): CellsPart {
  let host: GridHost | null = null;
  let custom = false;
  const recs = new WeakMap<HTMLElement, WidgetRec>();
  const fieldCols = new Map<string, Col>();
  const failed = new Set<string>();
  /** True while Enter on a link cell clicks its link: that click is not a click on the row. */
  let keyClick = false;

  function fieldCol(field: string): Col {
    let col = fieldCols.get(field);
    if (!col) {
      col = { field, path: field.includes('.') ? field.split('.') : null } as Col;
      if (fieldCols.size > 200) fieldCols.clear();
      fieldCols.set(field, col);
    }
    return col;
  }

  function span(className: string, part: string): HTMLElement {
    const el = document.createElement('span');
    el.className = `cell-widget ${className}`;
    el.setAttribute('part', part);
    return el;
  }

  function build(spec: CellSpec): WidgetRec {
    const rec: WidgetRec = { spec, root: null as unknown as HTMLElement, key: '\u0000' };
    switch (spec.kind) {
      case 'link': {
        const a = document.createElement('a');
        a.className = 'cell-widget cell-link';
        a.setAttribute('part', 'cell-link');
        a.rel = 'noopener noreferrer';
        // The cell is the stop in the grid's keyboard order; Enter on it follows the link.
        a.tabIndex = -1;
        if (spec.target) a.target = spec.target;
        rec.root = a;
        break;
      }
      case 'badge':
        rec.root = span('cell-badge', 'cell-badge');
        break;
      case 'progress': {
        rec.root = span('cell-progress', 'cell-progress');
        rec.root.setAttribute('role', 'progressbar');
        rec.root.setAttribute('aria-valuemin', String(spec.min));
        rec.root.setAttribute('aria-valuemax', String(spec.max));
        const track = document.createElement('span');
        track.className = 'cell-progress-track';
        track.setAttribute('part', 'cell-progress-track');
        rec.bar = document.createElement('span');
        rec.bar.className = 'cell-progress-bar';
        rec.bar.setAttribute('part', 'cell-progress-bar');
        track.appendChild(rec.bar);
        rec.label = document.createElement('span');
        rec.label.className = 'cell-progress-text';
        rec.label.setAttribute('aria-hidden', 'true');
        rec.root.append(track, rec.label);
        break;
      }
      case 'rating':
        rec.root = span('cell-rating', 'cell-rating');
        rec.root.setAttribute('role', 'img');
        break;
      case 'boolean':
        rec.root = span('cell-boolean', 'cell-boolean');
        rec.root.setAttribute('role', 'img');
        break;
      case 'image': {
        const img = document.createElement('img');
        img.className = 'cell-widget cell-image';
        img.setAttribute('part', 'cell-image');
        img.width = spec.size;
        img.height = spec.size;
        img.decoding = 'async';
        img.loading = 'lazy';
        img.referrerPolicy = 'no-referrer';
        img.draggable = false;
        rec.root = img;
        break;
      }
      case 'sparkline': {
        const svg = document.createElementNS(SVG, 'svg');
        svg.setAttribute('class', `cell-widget cell-sparkline cell-sparkline-${spec.variant}`);
        svg.setAttribute('part', 'cell-sparkline');
        svg.setAttribute('role', 'img');
        svg.setAttribute('viewBox', `0 0 ${SPARK_WIDTH} ${SPARK_HEIGHT}`);
        svg.setAttribute('preserveAspectRatio', 'none');
        svg.setAttribute('focusable', 'false');
        rec.path = document.createElementNS(SVG, 'path');
        svg.appendChild(rec.path);
        // charts slice: further paths only for what the column asks for, made once per widget.
        const more = (name: string) => {
          const path = document.createElementNS(SVG, 'path');
          path.setAttribute('class', name);
          svg.appendChild(path);
          return path;
        };
        if (spec.axis) rec.axisPath = more('cell-sparkline-axis');
        if (spec.variant === 'column' || spec.points & SPARK_NEGATIVE) {
          rec.negative = more('cell-sparkline-negative');
        }
        if (spec.points & ~SPARK_NEGATIVE) rec.marks = more('cell-sparkline-points');
        if (spec.variant === 'line' || spec.variant === 'area')
          svg.classList.add('cell-sparkline-dots');
        rec.root = svg;
        break;
      }
      case 'button': {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'cell-widget cell-button';
        button.setAttribute('part', 'cell-button');
        // The cell is the stop in the grid's keyboard order; Enter on it presses the button.
        button.tabIndex = -1;
        rec.root = button;
        break;
      }
      default:
        rec.root = span('cell-custom', 'cell-custom');
    }
    return rec;
  }

  const compact = (h: GridHost, n: number): string => {
    try {
      return n.toLocaleString(h.locale, { maximumFractionDigits: 2 });
    } catch {
      return String(n);
    }
  };

  // charts slice: what the x of a sparkline point is called. A date is named in the grid's
  // locale and the column's zone, with the time of day when the points lie within three days
  // and are not all at midnight there.
  const dates = new Map<string, Intl.DateTimeFormat>();
  const dateOf = (h: GridHost, spec: CellSpec, time: number, timed: boolean): string => {
    const key = `${h.locale ?? ''}|${spec.timeZone}|${timed}`;
    let format = dates.get(key);
    if (!format) {
      const options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' };
      if (timed) options.timeStyle = 'short';
      if (spec.timeZone !== '') options.timeZone = spec.timeZone;
      try {
        format = new Intl.DateTimeFormat(h.locale, options);
      } catch {
        format = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
      }
      if (dates.size >= 16) dates.clear();
      dates.set(key, format);
    }
    return format.format(time);
  };
  /** How far the wall clock of the column's zone is ahead of UTC at `time`, in milliseconds. */
  const aheadAt = (spec: CellSpec, time: number): number => {
    if (spec.timeZone === 'UTC') return 0;
    if (spec.timeZone === '') return -new Date(time).getTimezoneOffset() * 60_000;
    const key = `clock|${spec.timeZone}`;
    let format = dates.get(key);
    if (!format) {
      format = new Intl.DateTimeFormat('en-US', {
        timeZone: spec.timeZone,
        hourCycle: 'h23',
        hour: 'numeric',
        minute: 'numeric',
        second: 'numeric',
      });
      dates.set(key, format);
    }
    let seconds = 0;
    for (const part of format.formatToParts(time)) {
      if (part.type === 'hour') seconds += Number(part.value) * 3600;
      else if (part.type === 'minute') seconds += Number(part.value) * 60;
      else if (part.type === 'second') seconds += Number(part.value);
    }
    const utc = ((Math.floor(time / 1000) % 86_400) + 86_400) % 86_400;
    return (seconds - utc) * 1000;
  };
  /** Whether the dates of a sparkline are told apart by the time of day. */
  const timedOf = (spec: CellSpec, xs: readonly number[]): boolean => {
    if (xs.length === 0 || xs[xs.length - 1] - xs[0] >= 3 * 86_400_000) return false;
    const ahead = aheadAt(spec, xs[0]);
    for (const x of xs) if ((x + ahead) % 86_400_000 !== 0) return true;
    return false;
  };
  /** The x of point `index` as text: a date, a number, or the text it was given as. */
  const xText = (h: GridHost, spec: CellSpec, data: SparkData, index: number): string => {
    if (data.labels) return data.labels[index] ?? '';
    if (!data.xs) return '';
    const xs = data.xs;
    if (spec.xAxis !== 'time') return compact(h, xs[index]);
    return dateOf(h, spec, xs[index], timedOf(spec, xs));
  };

  /** Bring a widget in line with a cell's value. False when the value has no widget (plain text). */
  function update(h: GridHost, rec: WidgetRec, source: number, col: Col, text: string): boolean {
    const spec = rec.spec;
    const root = rec.root;
    const value = h.value(source, col);
    switch (spec.kind) {
      case 'link': {
        const raw = spec.hrefTemplate
          ? fillTemplate(spec.hrefTemplate, (field) => h.value(source, fieldCol(field)))
          : spec.hrefField
            ? h.value(source, fieldCol(spec.hrefField))
            : value;
        const href = safeHref(raw);
        const label = text || (typeof raw === 'string' ? raw : '');
        if (!href || !label) return false;
        const key = `${href}\n${label}`;
        if (key !== rec.key) {
          rec.key = key;
          (root as HTMLAnchorElement).href = href;
          root.textContent = label;
        }
        return true;
      }
      case 'badge': {
        if (text === '') return false;
        const tone: AeGridConditionalTone | null =
          (spec.toneMap &&
            value !== null &&
            typeof value !== 'object' &&
            spec.toneMap.get(String(value))) ||
          spec.tone;
        const key = `${tone ?? ''}\n${text}`;
        if (key !== rec.key) {
          rec.key = key;
          root.textContent = text;
          if (tone) root.setAttribute('data-tone', tone);
          else root.removeAttribute('data-tone');
        }
        return true;
      }
      case 'progress': {
        const n =
          typeof value === 'number'
            ? value
            : typeof value === 'string' && value !== ''
              ? Number(value)
              : NaN;
        if (!Number.isFinite(n)) return false;
        const key = `${n}\n${text}\n${col.header}`;
        if (key !== rec.key) {
          rec.key = key;
          const clamped = Math.min(spec.max, Math.max(spec.min, n));
          const share = ((clamped - spec.min) / (spec.max - spec.min)) * 100;
          root.setAttribute('aria-valuenow', String(clamped));
          root.setAttribute('aria-valuetext', text);
          root.setAttribute('aria-label', col.header || col.id);
          (rec.bar as HTMLElement).style.width = `${Math.round(share * 100) / 100}%`;
          (rec.label as HTMLElement).textContent = text;
        }
        return true;
      }
      case 'rating': {
        const n =
          typeof value === 'number'
            ? value
            : typeof value === 'string' && value !== ''
              ? Number(value)
              : NaN;
        if (!Number.isFinite(n)) return false;
        const stars = ratingStars(n, spec.max);
        // The name says what is drawn: the stars that are filled, not the value they are
        // rounded from. It is part of the key: it follows `messages`.
        const label = h.msg('cellRating', { value: stars, max: spec.max });
        const key = `${stars}\n${label}`;
        if (key !== rec.key) {
          rec.key = key;
          root.textContent = '★'.repeat(stars) + '☆'.repeat(spec.max - stars);
          root.setAttribute('aria-label', label);
        }
        return true;
      }
      case 'boolean': {
        const on = value === true || value === 1 || value === 'true';
        const off = value === false || value === 0 || value === 'false';
        if (!on && !off) return false;
        // The column's own words for true and false when it has them, else Yes and No.
        const named =
          col.format !== null && col.format.kind === 'boolean' && text !== String(value);
        const label = named ? text : h.msg(on ? 'cellYes' : 'cellNo');
        const key = `${on ? 1 : 0}\n${label}`;
        if (key !== rec.key) {
          rec.key = key;
          root.textContent = on ? '✓' : '✗';
          root.setAttribute('aria-label', label);
          root.setAttribute('data-value', on ? 'true' : 'false');
        }
        return true;
      }
      case 'image': {
        const src = safeImageSrc(spec.srcField ? h.value(source, fieldCol(spec.srcField)) : value);
        if (!src) return false;
        const altValue = spec.altField ? h.value(source, fieldCol(spec.altField)) : null;
        const alt =
          altValue === null || altValue === undefined || typeof altValue === 'object'
            ? ''
            : String(altValue).slice(0, 300);
        const key = `${src}\n${alt}`;
        if (key !== rec.key) {
          rec.key = key;
          (root as HTMLImageElement).alt = alt;
          (root as HTMLImageElement).src = src;
        }
        return true;
      }
      case 'sparkline': {
        // charts slice: points with an x (pairs, objects) stand where their x says.
        const data = sparkPoints(value, spec);
        const values = data.values;
        if (values.length === 0) return false;
        // The message as it stands (placeholders unfilled) and the locale are part of the key,
        // so the name follows `messages` and `locale` without being composed for every cell.
        const placed = data.xs ? `\n${data.xs.join(',')}` : '';
        const labelled = data.labels ? `\n${data.labels.join('\u0001')}` : '';
        const key = `${values.join(',')}${placed}${labelled}\n${h.locale ?? ''}\n${h.msg(data.xs ? 'cellSparklineSpan' : 'cellSparkline', undefined, values.length)}`;
        if (key !== rec.key) {
          rec.key = key;
          let low = values[0];
          let high = values[0];
          for (const n of values) {
            if (n < low) low = n;
            if (n > high) high = n;
          }
          // charts slice: a column sparkline draws its bars by sign; markers and the axis line.
          rec.values = values;
          rec.data = data;
          rec.names = undefined;
          const at = data.at;
          const column = spec.variant === 'column';
          const geometry =
            column || rec.axisPath || rec.negative || rec.marks
              ? sparkGeometry(values, spec.variant, SPARK_WIDTH, SPARK_HEIGHT, at)
              : null;
          if (geometry) {
            const bars = column || spec.variant === 'bar';
            const draw = (pick: (index: number) => boolean) =>
              bars ? geometry.bars(pick) : sparkDots(geometry, pick);
            rec.axisPath?.setAttribute('d', `M0 ${geometry.base}H${SPARK_WIDTH}`);
            rec.negative?.setAttribute(
              'd',
              draw((index) => values[index] < 0),
            );
            const wanted = spec.points & ~SPARK_NEGATIVE;
            rec.marks?.setAttribute(
              'd',
              draw((index) => (sparkKinds(values, geometry, index) & wanted) !== 0),
            );
          }
          (rec.path as SVGPathElement).setAttribute(
            'd',
            column && geometry
              ? geometry.bars((index) => values[index] >= 0)
              : sparkPath(values, spec.variant, SPARK_WIDTH, SPARK_HEIGHT, at),
          );
          const said = {
            count: values.length,
            min: compact(h, low),
            max: compact(h, high),
            last: compact(h, values[values.length - 1]),
          };
          root.setAttribute(
            'aria-label',
            data.xs
              ? h.msg(
                  'cellSparklineSpan',
                  {
                    ...said,
                    from: xText(h, spec, data, 0),
                    to: xText(h, spec, data, values.length - 1),
                  },
                  values.length,
                )
              : h.msg('cellSparkline', said, values.length),
          );
        }
        return true;
      }
      case 'button': {
        const label = spec.label || text;
        if (!label) return false;
        if (label !== rec.key) {
          rec.key = label;
          root.textContent = label;
        }
        return true;
      }
      case 'custom': {
        const render = custom ? registry.get(spec.name) : undefined;
        if (!render) return false;
        try {
          render({
            element: root as HTMLElement,
            value,
            text,
            rowId: h.source.rowId(source),
            columnId: col.id,
          });
          return true;
        } catch (error) {
          if (!failed.has(spec.name)) {
            failed.add(spec.name);
            warn(`cell renderer "${spec.name}" threw and its cells show text: ${String(error)}`);
          }
          return false;
        }
      }
      default:
        return false;
    }
  }

  const numeric = (value: unknown): number =>
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value !== ''
        ? Number(value)
        : NaN;

  /**
   * What `update` makes a widget show, as text. It follows the same rules without touching the
   * DOM, so it also answers for cells that are not rendered (find walks every row).
   */
  function label(source: number, col: Col, text: string): string {
    const h = host;
    const spec = col.cell ?? null;
    if (!h || !spec || source < 0) return text;
    switch (spec.kind) {
      case 'link': {
        if (text !== '') return text;
        const raw = spec.hrefTemplate
          ? fillTemplate(spec.hrefTemplate, (field) => h.value(source, fieldCol(field)))
          : spec.hrefField
            ? h.value(source, fieldCol(spec.hrefField))
            : h.value(source, col);
        return typeof raw === 'string' && safeHref(raw) ? raw : text;
      }
      case 'rating': {
        const n = numeric(h.value(source, col));
        return Number.isFinite(n)
          ? h.msg('cellRating', { value: ratingStars(n, spec.max), max: spec.max })
          : text;
      }
      case 'boolean': {
        const value = h.value(source, col);
        const on = value === true || value === 1 || value === 'true';
        const off = value === false || value === 0 || value === 'false';
        if (!on && !off) return text;
        const named =
          col.format !== null && col.format.kind === 'boolean' && text !== String(value);
        return named ? text : h.msg(on ? 'cellYes' : 'cellNo');
      }
      case 'image': {
        const src = safeImageSrc(
          spec.srcField ? h.value(source, fieldCol(spec.srcField)) : h.value(source, col),
        );
        if (!src) return text;
        const alt = spec.altField ? h.value(source, fieldCol(spec.altField)) : null;
        return alt === null || alt === undefined || typeof alt === 'object'
          ? ''
          : String(alt).slice(0, 300);
      }
      case 'sparkline':
        // A chart shows no text; its values are not what a reader would look for.
        return sparkPoints(h.value(source, col), spec).values.length > 0 ? '' : text;
      case 'button':
        return spec.label || text;
      default:
        // badge, progress and custom renderers show the formatted value.
        return text;
    }
  }

  const widget: CellWidget = (cell, _viewIndex, source, col, text) => {
    const h = host;
    const spec = col.cell ?? null;
    let rec = recs.get(cell);
    if (!h || !spec || source < 0 || !h.source.isLoaded(source)) {
      if (rec && rec.root.parentNode) rec.root.remove();
      return false;
    }
    if (!rec || rec.spec !== spec) {
      // Another column's cell element, or new columns: the widget is rebuilt once.
      if (rec) rec.root.remove();
      rec = build(spec);
      recs.set(cell, rec);
    }
    if (!update(h, rec, source, col, text)) {
      if (rec.root.parentNode) rec.root.remove();
      rec.key = '\u0000';
      return false;
    }
    if (rec.root.parentNode !== cell) cell.appendChild(rec.root);
    return true;
  };

  /** The data cell an event inside a widget belongs to. */
  function cellOf(h: GridHost, target: Element) {
    const cell = target.closest<HTMLElement>('[role="gridcell"]');
    if (!cell || !h.body.contains(cell)) return null;
    const id = cell.getAttribute('data-column-id');
    const col = id === null ? undefined : h.column(id);
    const row = Number(cell.parentElement?.getAttribute('aria-rowindex')) - h.rowIndexBase;
    if (!col || !col.cell || !(row >= 0) || h.cellElement(row, col.id) !== cell) return null;
    const source = h.view.kindAt(row) === ROW_DATA ? h.view.sourceAt(row) : -1;
    return source < 0 ? null : { row, source, col };
  }

  function act(h: GridHost, source: number, col: Col): void {
    h.emit('ae-grid-cell-action', {
      rowId: h.source.rowId(source),
      columnId: col.id,
      action: (col.cell as CellSpec).action || col.id,
    });
  }

  // charts slice: the tooltip of a sparkline point, with the pointer and the keyboard (spark.ts).
  const points = createSparkPoints(
    (cell) => {
      const rec = cell ? recs.get(cell) : undefined;
      if (!cell || !rec || rec.spec.kind !== 'sparkline' || !rec.spec.tip) return null;
      if (rec.root.parentNode !== cell || !rec.values || rec.values.length === 0) return null;
      // charts slice: the names of the points are made when a tooltip first asks for them.
      const data = rec.data;
      if (rec.names === undefined) {
        rec.names =
          data && (data.xs || data.labels)
            ? rec.values.map((_value, index) => xText(host as GridHost, rec.spec, data, index))
            : null;
      }
      return {
        root: rec.root as SVGSVGElement,
        values: rec.values,
        at: data ? data.at : null,
        names: rec.names,
        variant: rec.spec.variant,
        key: rec.key,
      };
    },
    compact,
    SPARK_WIDTH,
    SPARK_HEIGHT,
  );

  function onClick(event: MouseEvent): void {
    const h = host;
    if (!h || !(event.target instanceof Element)) return;
    if (keyClick) {
      // The link is followed; the grid does not take it for a press on the row.
      event.stopPropagation();
      return;
    }
    const button = event.target.closest('.cell-button');
    if (!button) return;
    const at = cellOf(h, button);
    if (at) act(h, at.source, at.col);
  }

  return {
    get custom(): boolean {
      return custom;
    },
    set custom(value: boolean) {
      if (custom === value) return;
      custom = value;
      host?.repaint(true);
    },

    connect(h: GridHost): void {
      host = h;
      h.setCellWidget(widget);
      // On the grid's own body: stays for the lifetime of the element.
      h.body.addEventListener('click', onClick);
      points.connect(h);
    },

    disconnect(): void {
      // Nothing outlives the document: no timers; the tooltip of a sparkline point takes its key
      // listener on the document with it.
      points.hide();
    },

    afterPaint: () => points.afterPaint(),

    label,

    keydown(event: KeyboardEvent, active: CellRef | null): boolean {
      const h = host;
      if (!h || !active || active.row < 0) return false;
      const spec = active.col.col.cell;
      // charts slice
      if (spec && spec.kind === 'sparkline' && spec.tip) return points.keydown(h, event, active);
      points.hide();
      if (!spec || (spec.kind !== 'link' && spec.kind !== 'button')) return false;
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
      if (event.key === ' ') {
        // Space presses a button, as it does on a button anywhere, also where rows can be
        // selected (the row is then selected from any other cell of it). A link has no Space.
        if (spec.kind !== 'button') return false;
      } else if (event.key !== 'Enter') return false;
      const col = active.col.col;
      const cell = h.cellElement(active.row, col.id);
      const rec = cell ? recs.get(cell) : undefined;
      if (!cell || !rec || rec.root.parentNode !== cell) return false;
      if (spec.kind === 'button') {
        const source = h.view.kindAt(active.row) === ROW_DATA ? h.view.sourceAt(active.row) : -1;
        if (source < 0) return false;
        act(h, source, col);
        return true;
      }
      keyClick = true;
      try {
        (rec.root as HTMLElement).click();
      } finally {
        keyClick = false;
      }
      return true;
    },
  };
}
