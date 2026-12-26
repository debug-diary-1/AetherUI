import { LitElement, html, nothing } from 'lit';
import type { PropertyValues } from 'lit';
import { ColumnModel } from './internal/columns.js';
import type { Col, RenderState, RowSource, RowView } from './internal/contracts.js';
import { CellFormatter } from './internal/format.js';
import { Renderer } from './internal/renderer.js';
import { createRowSource } from './internal/row-source.js';
import { IndexView } from './internal/row-view.js';
import { FixedRowMetrics, ScrollScale } from './internal/viewport.js';
import type { RowMetrics } from './internal/viewport.js';
import { warn } from './internal/warn.js';
import { gridStyles } from './styles.js';
import type { AeGridColumn, AeGridData, AeGridRenderEventDetail } from './types.js';

const DEFAULT_ROW_HEIGHT = 32;
const DEFAULT_HEADER_HEIGHT = 36;
const MIN_ROW_HEIGHT = 16;
const MAX_ROW_HEIGHT = 400;
const REANCHOR_DELAY = 160;

function clampSize(value: unknown, fallback: number, what: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    if (value !== undefined && value !== null) warn(`${what} must be a number; using ${fallback}`);
    return fallback;
  }
  const size = Math.min(MAX_ROW_HEIGHT, Math.max(MIN_ROW_HEIGHT, Math.round(value)));
  if (size !== value) warn(`${what} ${value} was clamped to ${size}`);
  return size;
}

/**
 * A virtualized data grid. Only the visible rows and columns exist in the DOM, so data sets of
 * millions of rows and hundreds of columns scroll smoothly. Columns and view state are plain JSON.
 *
 * @element ae-grid
 */
export class AeGrid extends LitElement {
  static styles = gridStyles;

  static properties = {
    columns: { type: Array, noAccessor: true },
    data: { attribute: false, noAccessor: true },
    rowId: { type: String, attribute: 'row-id', noAccessor: true },
    rowHeight: { type: Number, attribute: 'row-height', noAccessor: true },
    headerHeight: { type: Number, attribute: 'header-height', noAccessor: true },
    locale: { type: String, noAccessor: true },
    loading: { type: Boolean, reflect: true },
  };

  declare loading: boolean;

  private _columnsInput: AeGridColumn[] = [];
  private _dataInput: AeGridData = [];
  private _rowId = '';
  private _rowHeight = DEFAULT_ROW_HEIGHT;
  private _headerHeight = DEFAULT_HEADER_HEIGHT;
  private _locale = '';

  private _columns = new ColumnModel();
  private _formatter = new CellFormatter();
  private _source: RowSource = createRowSource([], '');
  private _view: RowView = new IndexView(null, 0);
  private _metrics: RowMetrics = new FixedRowMetrics(0, DEFAULT_ROW_HEIGHT);
  private _scale = new ScrollScale();
  private _renderer: Renderer | null = null;
  private _viewport!: HTMLElement;
  private _canvas!: HTMLElement;
  private _body!: HTMLElement;
  private _base!: HTMLElement;
  private _resizeObserver: ResizeObserver | null = null;
  private _viewportWidth = 0;
  private _viewportHeight = 0;
  private _scrollX = 0;
  private _contentVersion = 0;
  private _geometryKey = '';
  private _reanchorTimer = 0;
  private _lastRenderKey = '';
  private _pending: Promise<void> | null = null;

  constructor() {
    super();
    this.loading = false;
  }

  /** Column definitions as JSON. Invalid entries are ignored with a console warning. */
  get columns(): AeGridColumn[] {
    return this._columnsInput;
  }

  set columns(value: AeGridColumn[]) {
    const old = this._columnsInput;
    this._columnsInput = value;
    this._columns.setDefs(value);
    this._formatter.reset();
    this._contentVersion++;
    this.requestUpdate('columns', old);
  }

  /** Rows: an array of objects, or `{ columns, rowCount }` with one array or typed array per field. */
  get data(): AeGridData {
    return this._dataInput;
  }

  set data(value: AeGridData) {
    const old = this._dataInput;
    this._dataInput = value;
    this._setSource();
    this.requestUpdate('data', old);
  }

  /** Field that identifies a row. Without it, a row is identified by its index in `data`. */
  get rowId(): string {
    return this._rowId;
  }

  set rowId(value: string) {
    const old = this._rowId;
    this._rowId = typeof value === 'string' ? value : '';
    this._setSource();
    this.requestUpdate('rowId', old);
  }

  /** Height of a row in CSS pixels (16–400). Default 32. */
  get rowHeight(): number {
    return this._rowHeight;
  }

  set rowHeight(value: number) {
    const old = this._rowHeight;
    this._rowHeight = clampSize(value, DEFAULT_ROW_HEIGHT, 'rowHeight');
    this.requestUpdate('rowHeight', old);
  }

  /** Height of the header row in CSS pixels (16–400). Default 36. */
  get headerHeight(): number {
    return this._headerHeight;
  }

  set headerHeight(value: number) {
    const old = this._headerHeight;
    this._headerHeight = clampSize(value, DEFAULT_HEADER_HEIGHT, 'headerHeight');
    this.requestUpdate('headerHeight', old);
  }

  /** BCP 47 language tag for number and date formatting and text sorting. Default: the browser's locale. */
  get locale(): string {
    return this._locale;
  }

  set locale(value: string) {
    const old = this._locale;
    this._locale = typeof value === 'string' ? value : '';
    this._formatter.setLocale(this._locale);
    this._contentVersion++;
    this.requestUpdate('locale', old);
  }

  /** Number of rows in the current view (after filtering). */
  get rowCount(): number {
    return this._view.rowCount;
  }

  /** Number of rows in `data`. */
  get totalRowCount(): number {
    return this._source.rowCount;
  }

  private _setSource(): void {
    this._source = createRowSource(this._dataInput, this._rowId);
    this._view = new IndexView(null, this._source.rowCount);
    this._contentVersion++;
  }

  /**
   * Resolves when pending sorting, filtering and rendering have finished and the DOM shows the
   * current state.
   */
  async whenIdle(): Promise<void> {
    do {
      await this.updateComplete;
      if (this._pending) await this._pending;
    } while (this._pending || this.isUpdatePending);
  }

  /** Scroll so that the row at `rowIndex` (index in the current view) is visible. */
  scrollToRow(rowIndex: number): void {
    if (!this._renderer || !Number.isFinite(rowIndex)) return;
    const count = this._view.rowCount;
    if (count === 0) return;
    const index = Math.min(count - 1, Math.max(0, Math.floor(rowIndex)));
    this._syncGeometry();
    const top = this._metrics.top(index);
    const bottom = top + this._metrics.height(index);
    const viewTop = this._scale.virtualTop;
    const height = this._bodyHeight;
    if (top < viewTop) this._scrollToVirtual(top);
    else if (bottom > viewTop + height) this._scrollToVirtual(bottom - height);
    else this._paint();
  }

  connectedCallback(): void {
    super.connectedCallback();
    if (!this.hasAttribute('role')) this.setAttribute('role', 'grid');
    if (this._viewport && !this._resizeObserver) this._observe();
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this._resizeObserver?.disconnect();
    this._resizeObserver = null;
    clearTimeout(this._reanchorTimer);
  }

  protected firstUpdated(): void {
    const root = this.renderRoot as ShadowRoot;
    this._base = root.querySelector('.base') as HTMLElement;
    this._viewport = root.querySelector('.viewport') as HTMLElement;
    this._canvas = root.querySelector('.canvas') as HTMLElement;
    this._body = root.querySelector('.body') as HTMLElement;
    this._renderer = new Renderer(root.querySelector('.header') as HTMLElement, this._body);
    this._viewport.addEventListener('scroll', this._onScroll, { passive: true });
    this._observe();
  }

  private _observe(): void {
    this._resizeObserver = new ResizeObserver(() => {
      if (this._measure()) this._paint();
    });
    this._resizeObserver.observe(this._viewport);
    this._measure();
  }

  private _measure(): boolean {
    const width = this._viewport.clientWidth;
    const height = this._viewport.clientHeight;
    if (width === this._viewportWidth && height === this._viewportHeight) return false;
    this._viewportWidth = width;
    this._viewportHeight = height;
    return true;
  }

  private get _bodyHeight(): number {
    return Math.max(0, this._viewportHeight - this._headerHeight);
  }

  protected updated(_changed: PropertyValues): void {
    this._paint();
  }

  /** Size the scrollable area. Runs before every paint; does nothing when sizes are unchanged. */
  private _syncGeometry(): void {
    const layout = this._columns.layout;
    const count = this._view.rowCount;
    const key = `${count}|${this._rowHeight}|${this._headerHeight}|${this._bodyHeight}|${layout.totalWidth}`;
    if (key === this._geometryKey) return;
    this._geometryKey = key;
    if (this._metrics.count !== count || this._metrics.height(0) !== this._rowHeight) {
      this._metrics = new FixedRowMetrics(count, this._rowHeight);
    }
    const physical = this._scale.resize(this._metrics.total, this._bodyHeight);
    this._base.style.setProperty('--_rh', `${this._rowHeight}px`);
    this._base.style.setProperty('--_hh', `${this._headerHeight}px`);
    this._canvas.style.width = `${layout.totalWidth}px`;
    this._body.style.height = `${this._scale.bodyHeight}px`;
    this.setAttribute('aria-rowcount', String(count + 1));
    this.setAttribute('aria-colcount', String(layout.cols.length));
    this._applyScrollTop(physical);
  }

  private _applyScrollTop(physical: number): void {
    if (Math.abs(this._viewport.scrollTop - physical) >= 1) this._viewport.scrollTop = physical;
    this._scale.settle(this._viewport.scrollTop);
  }

  private _scrollToVirtual(virtualTop: number): void {
    this._applyScrollTop(this._scale.moveTo(virtualTop));
    this._paint();
  }

  private _onScroll = (): void => {
    const again = this._scale.scrolled(this._viewport.scrollTop);
    if (again !== null) this._applyScrollTop(again);
    this._scrollX = Math.abs(this._viewport.scrollLeft);
    this._paint();
    if (this._scale.scaled) {
      clearTimeout(this._reanchorTimer);
      this._reanchorTimer = window.setTimeout(() => {
        const physical = this._scale.reanchor();
        if (physical !== null) {
          this._applyScrollTop(physical);
          this._paint();
        }
      }, REANCHOR_DELAY);
    }
  };

  private _text = (sourceIndex: number, col: Col): string =>
    this._formatter.text(this._source.value(sourceIndex, col), col);

  private _isSelected = (): boolean => false;

  private _sortStateOf = (): null => null;

  /** Bring the DOM up to date now. Safe to call at any time after the first render. */
  private _paint(): void {
    const renderer = this._renderer;
    if (!renderer) return;
    this._syncGeometry();
    const state: RenderState = {
      layout: this._columns.layout,
      view: this._view,
      source: this._source,
      metrics: this._metrics,
      virtualTop: this._scale.virtualTop,
      scrollOffset: this._scale.offset,
      scrollX: this._scrollX,
      bodyHeight: this._bodyHeight,
      viewportWidth: this._viewportWidth,
      activeRow: -2,
      activeColId: null,
      contentVersion: this._contentVersion,
      text: this._text,
      isSelected: this._isSelected,
      selectable: false,
      sortStateOf: this._sortStateOf,
      headerCheck: null,
    };
    const window = renderer.paint(state);
    const key = `${window.firstRow}|${window.lastRow}|${window.firstCol}|${window.lastCol}|${this._contentVersion}|${state.layout.version}`;
    if (key !== this._lastRenderKey) {
      this._lastRenderKey = key;
      this._emit<AeGridRenderEventDetail>('ae-grid-render', {
        firstRow: window.firstRow,
        lastRow: window.lastRow,
        rowCount: this._view.rowCount,
      });
    }
  }

  private _emit<T>(name: string, detail: T): void {
    this.dispatchEvent(new CustomEvent<T>(name, { detail, bubbles: true, composed: true }));
  }

  protected render() {
    const empty = !this.loading && this._view.rowCount === 0;
    return html`
      <div class="base" part="base">
        <div class="viewport" part="viewport">
          <div class="canvas">
            <div class="header" part="header" role="rowgroup"></div>
            <div class="body" part="body" role="rowgroup"></div>
          </div>
        </div>
        ${
          empty
            ? html`<div class="overlay empty" part="empty">
                <slot name="empty">No rows to show</slot>
              </div>`
            : nothing
        }
        ${
          this.loading
            ? html`<div class="overlay loading" part="loading">
                <slot name="loading">Loading…</slot>
              </div>`
            : nothing
        }
      </div>
    `;
  }
}

/** Register `<ae-grid>`. Safe to call more than once and from several bundles. */
export function defineAeGrid(): void {
  if (!customElements.get('ae-grid')) customElements.define('ae-grid', AeGrid);
}

declare global {
  interface HTMLElementTagNameMap {
    'ae-grid': AeGrid;
  }
}
