import { LitElement, html, TemplateResult, PropertyValues } from 'lit';
import { property, state } from 'lit/decorators.js';
import { live } from 'lit/directives/live.js';
import { repeat } from 'lit/directives/repeat.js';
import { styleMap } from 'lit/directives/style-map.js';
import { DATATABLE_ELEMENT_NAME } from './constants';
import { datatableStyles } from './styles';
import { DataTableController } from './controllers/datatable-controller';
import { ColumnDef } from './models/column-model';
import { SortDirection } from './models/sort-model';
import './ae-datatable-header';
import './ae-datatable-row';
import './ae-datatable-cell';

/**
 * A data table component for displaying and manipulating tabular data
 * @deprecated Use `<ae-grid>` from `@aetherui-kit/grid`. This package gets no new features and
 * will be removed; its README has a migration table.
 * Sort buttons support Enter/Space; resize separators support Left/Right,
 * Shift+Left/Right and Home. Table, row and cell semantics expose the data.
 * @element ae-datatable
 *
 * @property {Object[]} data - Array of data objects to display in the table
 * @property {ColumnDef[]} columns - Column definitions for the table
 * @property {boolean} sortable - Whether the table supports sorting (global setting)
 * @property {boolean} filterable - Whether the table supports filtering (global setting)
 * @property {boolean} selectable - Whether rows can be selected
 * @property {string} selectionMode - Selection mode ('single' or 'multiple'); changes retain at most one selection in single mode.
 * Selected row keys are strings derived from id, then _id, then serialized row data.
 * Select-all acts on the visible rows and is available only in multiple mode.
 * @property {boolean} paginated - Whether to split rows into pages and show page controls. When false (the default) every row is rendered.
 * @property {number} pageSize - Number of rows per page while paginated (default 10). It can be set before or after data and is kept when data is re-assigned;
 * changing it returns to the first page. The current page is kept across data changes and clamped to the last page that still exists.
 * A fraction counts as the whole number below it (at least 1); a size that is not a positive number shows every row on one page.
 * @property {string} emptyMessage - Message to display when there is no data
 * @property {boolean} resizable - Whether columns can be resized
 *
 * @fires {CustomEvent} ae-datatable-sort - Fired when a column is sorted
 * @fires {CustomEvent} ae-datatable-filter - Fired when data is filtered
 * @fires {CustomEvent} ae-datatable-select - Fired when row selection changes
 * @fires {CustomEvent} ae-datatable-page - Fired when page changes
 * @fires {CustomEvent} ae-datatable-resize - Fired when a column is resized
 *
 * @slot toolbar - Custom toolbar content at the top of the table
 * @slot footer - Custom footer content
 * @slot empty - Content to display when there is no data
 *
 * @csspart base - The table container
 * @csspart header - The table header
 * @csspart body - The table body
 * @csspart row - Table rows
 * @csspart cell - Table cells
 * @csspart toolbar - The toolbar container
 * @csspart footer - The footer container
 * @csspart pagination - The pagination control container
 *
 * @cssproperty --ae-datatable-border-color - Border color
 * @cssproperty --ae-datatable-header-bg - Header background color
 * @cssproperty --ae-datatable-hover-bg - Row hover background color
 * @cssproperty --ae-datatable-selected-bg - Selected row background color
 * @cssproperty --ae-datatable-cell-padding - Cell padding
 * @cssproperty --ae-datatable-row-height - Row height
 * @cssproperty --ae-datatable-header-height - Header height
 * @cssproperty --ae-datatable-border-radius - Table border radius
 * @cssproperty --ae-datatable-text-color - Text color
 * @cssproperty --ae-datatable-empty-text-color - Empty state text color
 * @cssproperty --ae-datatable-header-text-color - Header text color
 * @cssproperty --ae-datatable-resize-handle-color - Column resize handle color
 */
export class AeDataTable<T extends Record<string, unknown>> extends LitElement {
  static styles = datatableStyles;

  /** Accessible name forwarded reactively to the inner table. */
  @property({ type: String, attribute: 'aria-label' })
  override ariaLabel: string | null = null;

  /**
   * The data to display in the table
   */
  @property({ type: Array })
  data: T[] = [];

  /**
   * Column definitions
   */
  @property({ type: Array })
  columns: ColumnDef<T>[] = [];

  /**
   * Whether the table supports sorting
   */
  @property({ type: Boolean, reflect: true })
  sortable = true;

  /**
   * Whether the table supports filtering
   */
  @property({ type: Boolean, reflect: true })
  filterable = true;

  /**
   * Whether rows can be selected
   */
  @property({ type: Boolean, reflect: true })
  selectable = false;

  /**
   * Selection mode ('single' or 'multiple')
   */
  @property({ type: String, reflect: true, attribute: 'selection-mode' })
  selectionMode: 'single' | 'multiple' = 'multiple';

  /**
   * Whether to split rows into pages and show page controls.
   * When false every row is rendered.
   */
  @property({ type: Boolean, reflect: true })
  paginated = false;

  /**
   * Number of rows per page while paginated. Kept when data is re-assigned;
   * changing it returns to the first page.
   */
  @property({ type: Number, reflect: true, attribute: 'page-size' })
  pageSize = 10;

  /**
   * Message to display when there is no data
   */
  @property({ type: String, reflect: true, attribute: 'empty-message' })
  emptyMessage = 'No data to display';

  /**
   * Whether columns can be resized
   */
  @property({ type: Boolean, reflect: true })
  resizable = true;

  /**
   * The controller managing all data operations
   */
  private controller = new DataTableController<T>(this);

  /**
   * Global filter value
   */
  @state()
  private globalFilter = '';

  /**
   * Whether the data is initialized
   */
  @state()
  private initialized = false;

  /**
   * Styles for the grid columns
   */
  @state()
  private gridTemplateColumns = '';

  /**
   * Handle component first updated
   */
  firstUpdated() {
    this.initializeController();
  }

  /**
   * Handle property changes
   */
  updated(changedProperties: PropertyValues) {
    if (changedProperties.has('data') || changedProperties.has('columns')) {
      this.initializeController();
    }

    if (changedProperties.has('selectable') || changedProperties.has('selectionMode')) {
      this.controller.setSelectionMode(this.selectable ? this.selectionMode : 'none');
    }

    if (changedProperties.has('paginated') || changedProperties.has('pageSize')) {
      this.syncPagination();
    }
  }

  /**
   * Forward the pagination properties to the controller. They are independent
   * of data, so this is safe before the table has any.
   */
  private syncPagination() {
    this.controller.setPaginationEnabled(this.paginated);
    // A whole number of rows: a fraction counts as the whole number below it, and at least 1.
    // A size that is not a positive number keeps meaning one page that holds every row.
    const size = Number(this.pageSize);
    this.controller.setPageSize(size > 0 ? Math.max(1, Math.trunc(size)) : size);
  }

  /**
   * Initialize the controller with data and columns
   */
  private initializeController() {
    if (this.data.length > 0 && this.columns.length > 0) {
      this.syncPagination();
      this.controller.initialize(this.data, this.columns);
      this.controller.setSelectionMode(this.selectable ? this.selectionMode : 'none');
      this.updateGridTemplateColumns();
      this.initialized = true;
    }
  }

  /**
   * Update the grid columns CSS definition
   */
  private updateGridTemplateColumns() {
    const visibleColumns = this.controller.getVisibleColumns();
    const columnsStyle = visibleColumns
      .map((col) => {
        const width = this.controller.getColumn(col.id)?.width || '1fr';
        return typeof width === 'number' ? `${width}px` : width;
      })
      .join(' ');

    this.gridTemplateColumns = columnsStyle;
  }

  /**
   * Handle column sort
   * @param columnId Column to sort by
   * @param direction Sort direction
   * @param multiSort Whether to allow multi-column sorting
   */
  handleSort(columnId: string, direction: SortDirection, multiSort = false) {
    this.controller.setSortState(columnId, direction, multiSort);

    // Dispatch sort event
    this.dispatchEvent(
      new CustomEvent('ae-datatable-sort', {
        detail: {
          columnId,
          direction,
          sortState: this.controller.getSortState(),
        },
        bubbles: true,
        composed: true,
      }),
    );
  }

  /**
   * Handle global filter change
   * @param e Input event
   */
  handleGlobalFilterChange(e: Event) {
    const input = e.target as HTMLInputElement;
    this.globalFilter = input.value;
    this.controller.setGlobalFilter(input.value);

    // Dispatch filter event
    this.dispatchEvent(
      new CustomEvent('ae-datatable-filter', {
        detail: {
          globalFilter: input.value,
          filterState: this.controller.getFilterState(),
        },
        bubbles: true,
        composed: true,
      }),
    );
  }

  /**
   * Handle column filter change
   * @param columnId Column ID
   * @param value Filter value
   */
  handleColumnFilter(columnId: string, value: string) {
    this.controller.setColumnFilter(columnId, value);

    // Dispatch filter event
    this.dispatchEvent(
      new CustomEvent('ae-datatable-filter', {
        detail: {
          columnId,
          value,
          filterState: this.controller.getFilterState(),
        },
        bubbles: true,
        composed: true,
      }),
    );
  }

  /**
   * Handle row selection
   * @param rowId Row ID
   */
  handleRowSelect(rowId: string | number) {
    if (!this.selectable) return;

    this.controller.toggleRowSelection(rowId);

    // Dispatch selection event
    this.dispatchEvent(
      new CustomEvent('ae-datatable-select', {
        detail: {
          selectedRows: this.controller.getSelectedRows(),
        },
        bubbles: true,
        composed: true,
      }),
    );
  }

  /**
   * Handle select all rows
   */
  handleSelectAll() {
    if (!this.selectable || this.selectionMode !== 'multiple') return;
    const allSelected = this.controller.getVisibleSelectionState().all;

    if (allSelected) {
      this.controller.deselectAllRows();
    } else {
      this.controller.selectAllRows();
    }

    // Dispatch selection event
    this.dispatchEvent(
      new CustomEvent('ae-datatable-select', {
        detail: {
          selectedRows: this.controller.getSelectedRows(),
        },
        bubbles: true,
        composed: true,
      }),
    );
  }

  /**
   * Handle page change
   * @param page Page number
   */
  handlePageChange(page: number) {
    this.controller.setPage(page);
    const paginationState = this.controller.getPaginationState();

    // Dispatch page event
    this.dispatchEvent(
      new CustomEvent('ae-datatable-page', {
        detail: {
          page: paginationState.page,
          paginationState,
        },
        bubbles: true,
        composed: true,
      }),
    );
  }

  /**
   * Handle column resize
   * @param columnId Column ID
   * @param width New width in pixels
   */
  handleColumnResize(columnId: string, width: number) {
    this.controller.setColumnWidth(columnId, width);
    this.updateGridTemplateColumns();

    // Dispatch resize event
    this.dispatchEvent(
      new CustomEvent('ae-datatable-resize', {
        detail: {
          columnId,
          width,
        },
        bubbles: true,
        composed: true,
      }),
    );
  }

  /**
   * Render pagination controls
   */
  private renderPagination() {
    if (!this.paginated) {
      return html``;
    }

    const { page, pageSize, totalItems, totalPages } = this.controller.getPaginationState();
    // The first page starts at the first row whatever the size is (an endless size has one page).
    const start = totalItems === 0 ? 0 : page <= 1 ? 1 : (page - 1) * pageSize + 1;
    const end = pageSize > 0 ? Math.min(page * pageSize, totalItems) : totalItems;

    return html`
      <div class="datatable__footer" part="footer">
        <div class="datatable__pagination-info">Showing ${start}-${end} of ${totalItems} items</div>
        <div class="datatable__pagination" part="pagination">
          <button ?disabled=${page === 1} @click=${() => this.handlePageChange(1)}>First</button>
          <button ?disabled=${page === 1} @click=${() => this.handlePageChange(page - 1)}>
            Previous
          </button>
          <span>Page ${page} of ${totalPages}</span>
          <button ?disabled=${page === totalPages} @click=${() => this.handlePageChange(page + 1)}>
            Next
          </button>
          <button
            ?disabled=${page === totalPages}
            @click=${() => this.handlePageChange(totalPages)}
          >
            Last
          </button>
        </div>
      </div>
    `;
  }

  /**
   * Render filter toolbar
   */
  private renderToolbar() {
    // Default toolbar with filter input
    const defaultToolbar = this.filterable
      ? html`
          <div class="datatable__filter">
            <input
              type="text"
              aria-label="Search rows"
              placeholder="Search..."
              .value=${this.globalFilter}
              @input=${this.handleGlobalFilterChange}
            />
          </div>
        `
      : html``;

    return html`
      <div class="datatable__toolbar" part="toolbar">
        <slot name="toolbar">${defaultToolbar}</slot>
      </div>
    `;
  }

  /**
   * Render table header
   */
  private renderHeader() {
    const visibleColumns = this.controller.getVisibleColumns();
    const sortState = this.controller.getSortState();

    const headerStyle = {
      gridTemplateColumns: this.gridTemplateColumns,
    };

    return html`
      <div class="datatable__header" part="header" role="row" style=${styleMap(headerStyle)}>
        ${
          this.selectable
            ? html`
                <div class="datatable__header-cell" role="columnheader">
                  ${
                    this.selectionMode === 'multiple'
                      ? html`<input
                          type="checkbox"
                          aria-label="Select all rows"
                          .checked=${live(this.controller.getVisibleSelectionState().all)}
                          .indeterminate=${live(this.controller.getVisibleSelectionState().some)}
                          @change=${this.handleSelectAll}
                        />`
                      : ''
                  }
                </div>
              `
            : ''
        }
        ${visibleColumns.map((column) => {
          const sortInfo = sortState.find((s) => s.id === column.id);

          return html`
            <ae-datatable-header
              id=${column.id}
              .sortable=${this.sortable && column.sortable !== false}
              .resizable=${this.resizable && column.resizable !== false}
              .direction=${sortInfo?.direction || 'none'}
              .align=${column.align || 'left'}
              @ae-datatable-header-sort=${(e: CustomEvent) =>
                this.handleSort(column.id, e.detail.direction, e.detail.multiSort)}
              @ae-datatable-header-resize=${(e: CustomEvent) =>
                this.handleColumnResize(column.id, e.detail.width)}
            >
              ${typeof column.header === 'string' ? column.header : column.header}
            </ae-datatable-header>
          `;
        })}
      </div>
    `;
  }

  /**
   * Render table body
   */
  private renderBody() {
    const processedData = this.controller.getProcessedData();
    const visibleColumns = this.controller.getVisibleColumns();

    if (processedData.length === 0) {
      return html`
        <div class="datatable__body" part="body" role="rowgroup">
          <div class="datatable__empty" role="row">
            <div role="cell">
              <slot name="empty">${this.emptyMessage}</slot>
            </div>
          </div>
        </div>
      `;
    }

    return html`
      <div class="datatable__body" part="body" role="rowgroup">
        ${repeat(processedData, (item: T, index) => {
          const rowId = this.controller.getRowId(item);
          const isSelected = this.controller.isRowSelected(rowId);

          return html`
            <ae-datatable-row
              id=${String(rowId)}
              ?selected=${isSelected}
              ?selectable=${this.selectable}
              @click=${() => this.selectable && this.handleRowSelect(rowId)}
            >
              ${
                this.selectable
                  ? html`
                      <ae-datatable-cell align="center">
                        <input
                          type="checkbox"
                          aria-label=${`Select row ${index + 1}`}
                          .checked=${live(isSelected)}
                        />
                      </ae-datatable-cell>
                    `
                  : ''
              }
              ${visibleColumns.map((column) => {
                let cellContent: string | TemplateResult;

                if (column.renderer) {
                  // Use custom renderer if provided
                  const value = column.accessor
                    ? column.accessor(item)
                    : column.field
                      ? item[column.field]
                      : null;
                  cellContent = column.renderer(value, item);
                } else {
                  // Get value from accessor or field
                  let value;
                  if (column.accessor) {
                    value = column.accessor(item);
                  } else if (column.field) {
                    value = item[column.field];
                  } else {
                    value = '';
                  }

                  // Format value if formatter is provided
                  if (column.format && value !== undefined && value !== null) {
                    cellContent = column.format(value);
                  } else {
                    cellContent = value !== undefined && value !== null ? String(value) : '';
                  }
                }

                return html`
                  <ae-datatable-cell data-column=${column.id} align=${column.align || 'left'}>
                    ${cellContent}
                  </ae-datatable-cell>
                `;
              })}
            </ae-datatable-row>
          `;
        })}
      </div>
    `;
  }

  render() {
    if (!this.initialized) {
      return html`<div part="base">Loading...</div>`;
    }

    return html`
      <div class="datatable" part="base">
        ${this.renderToolbar()}
        <div class="datatable__table" role="table" aria-label=${this.ariaLabel || 'Data table'}>
          ${this.renderHeader()} ${this.renderBody()}
        </div>
        ${this.renderPagination()}
      </div>
    `;
  }
}

// Define the custom elements
if (!customElements.get(DATATABLE_ELEMENT_NAME)) {
  customElements.define(DATATABLE_ELEMENT_NAME, AeDataTable);
}
