import { ReactiveController, ReactiveControllerHost } from 'lit';
import { ColumnDef } from '../models/column-model';
import { SortingState, SortDirection } from '../models/sort-model';
import { ColumnFiltersState as FilterState } from '../models/filter-model';
import { PaginationState } from '../models/pagination-model';
import { ColumnManager } from '../core/column-manager';
import { SortManager } from '../core/sort-manager';
import { FilterManager } from '../core/filter-manager';
import { SelectionManager, type SelectionMode } from '../core/selection-manager';
import { PaginationManager } from '../core/pagination-manager';

/**
 * A reactive controller for datatable components that handles all data operations
 * like sorting, filtering, selection, and pagination
 */
export class DataTableController<T> implements ReactiveController {
  private _host: ReactiveControllerHost;
  private _data: T[] = [];
  private _processedData: T[] = [];
  private _paginated = false;

  // Core managers
  private _columnManager: ColumnManager<T>;
  private _sortManager: SortManager<T>;
  private _filterManager: FilterManager<T>;
  private _selectionManager: SelectionManager<T>;
  private _paginationManager: PaginationManager;

  /**
   * Creates a new DataTableController
   * @param host The reactive controller host
   */
  constructor(host: ReactiveControllerHost) {
    this._host = host;
    this._columnManager = new ColumnManager<T>();
    this._sortManager = new SortManager<T>();
    this._filterManager = new FilterManager<T>();
    this._selectionManager = new SelectionManager<T>();
    this._paginationManager = new PaginationManager();

    host.addController(this);
  }

  /**
   * Initialize the data and columns
   * @param data Data array
   * @param columns Column definitions
   */
  initialize(data: T[], columns: ColumnDef<T>[]): void {
    this._data = [...data];
    this._columnManager.initialize(columns);
    this._sortManager.initialize();
    this._filterManager.initialize();
    this._selectionManager.initialize();
    // Page size and current page belong to the table rather than to one data
    // assignment, so they are kept; processData clamps the page to the new data.

    this.processData();
  }

  /**
   * Process the data with current sorting, filtering, and pagination.
   * Rows are sliced into a page only while pagination is enabled.
   */
  private processData(): void {
    let result = [...this._data];

    // Apply filters
    result = this._filterManager.applyFilters(result, this._columnManager.getAllColumns());

    // Apply sorting
    result = this._sortManager.applySort(result, this._columnManager.getAllColumns());

    // Update pagination with new data length
    this._paginationManager.updateTotalItems(result.length);

    // Keep the current page inside the pages that exist for this row count
    const { page, pageSize, totalPages } = this._paginationManager.getPaginationState();
    const currentPage = Math.min(Math.max(1, Math.trunc(page) || 1), totalPages);
    if (currentPage !== page) {
      this._paginationManager.setPage(currentPage);
    }

    // Get current page data
    if (this._paginated && pageSize > 0) {
      // The first page starts at the first row: an endless page size times no pages is not a number.
      const start = currentPage <= 1 ? 0 : (currentPage - 1) * pageSize;
      result = result.slice(start, start + pageSize);
    }

    this._processedData = result;
    this._host.requestUpdate();
  }

  /**
   * Called when the host is connected to the DOM
   */
  hostConnected(): void {
    // Nothing to do
  }

  /**
   * Called when the host is disconnected from the DOM
   */
  hostDisconnected(): void {
    // Nothing to do
  }

  /**
   * Get all column definitions
   */
  getAllColumns(): ColumnDef<T>[] {
    return this._columnManager.getAllColumns();
  }

  /**
   * Get visible column definitions
   */
  getVisibleColumns(): ColumnDef<T>[] {
    return this._columnManager.getVisibleColumns();
  }

  /**
   * Get a column by ID
   */
  getColumn(id: string): ColumnDef<T> | undefined {
    return this._columnManager.getColumn(id);
  }

  /**
   * Set column visibility
   */
  setColumnVisibility(columnId: string, visible: boolean): void {
    this._columnManager.setColumnVisibility(columnId, visible);
    this._host.requestUpdate();
  }

  /**
   * Set multiple column visibilities
   */
  setColumnVisibilities(visibilityState: Record<string, boolean>): void {
    this._columnManager.setColumnVisibilities(visibilityState);
    this._host.requestUpdate();
  }

  /**
   * Set column width
   */
  setColumnWidth(columnId: string, width: number): void {
    this._columnManager.setColumnWidth(columnId, width);
    this._host.requestUpdate();
  }

  /**
   * Reorder columns
   */
  setColumnOrder(columnOrder: string[]): void {
    this._columnManager.setColumnOrder(columnOrder);
    this._host.requestUpdate();
  }

  /**
   * Get current sort state
   */
  getSortState(): SortingState {
    return this._sortManager.getSorting();
  }

  /**
   * Set sort state
   */
  setSortState(columnId: string, direction: SortDirection, multiSort = false): void {
    const current = multiSort ? this._sortManager.getSorting() : [];
    const next = { id: columnId, direction, desc: direction === 'desc' };
    this._sortManager.setSorting(
      direction === 'none'
        ? current.filter((sort) => sort.id !== columnId)
        : current.some((sort) => sort.id === columnId)
          ? current.map((sort) => (sort.id === columnId ? next : sort))
          : [...current, next],
    );
    this.processData();
  }

  /**
   * Clear all sorting
   */
  clearSort(): void {
    this._sortManager.clearSorting();
    this.processData();
  }

  /**
   * Get current filter state
   */
  getFilterState(): FilterState {
    return this._filterManager.getColumnFilters();
  }

  /**
   * Set global filter
   */
  setGlobalFilter(filter: string): void {
    this._filterManager.setGlobalFilter(filter);
    this.processData();
  }

  /**
   * Set column filter
   */
  setColumnFilter(columnId: string, filter: string): void {
    this._filterManager.setColumnFilter(columnId, filter);
    this.processData();
  }

  /**
   * Clear all filters
   */
  clearFilters(): void {
    this._filterManager.clearFilters();
    this.processData();
  }

  /** Configure selection through the same manager used by row and header controls. */
  setSelectionMode(mode: SelectionMode): void {
    const selected = this._selectionManager.getSelectedRows();
    const ids = mode === 'none' ? [] : mode === 'single' ? selected.slice(0, 1) : selected;
    this._selectionManager.initialize(Object.fromEntries(ids.map((id) => [id, true])), {
      selectionMode: mode,
    });
    this._host.requestUpdate();
  }

  getRowId(row: T): string {
    return this._selectionManager.getRowId(row);
  }

  getVisibleSelectionState(): { all: boolean; some: boolean } {
    const count = this._processedData.filter((row) =>
      this.isRowSelected(this.getRowId(row)),
    ).length;
    return {
      all: count > 0 && count === this._processedData.length,
      some: count > 0 && count < this._processedData.length,
    };
  }

  /**
   * Get selected row IDs
   */
  getSelectedRows(): (string | number)[] {
    return this._selectionManager.getSelectedRows();
  }

  /**
   * Set row selection state
   */
  setRowSelection(rowId: string | number, selected: boolean): void {
    this._selectionManager.setRowSelection(rowId, selected);
    this._host.requestUpdate();
  }

  /**
   * Toggle row selection
   */
  toggleRowSelection(rowId: string | number): void {
    this._selectionManager.toggleRowSelection(rowId);
    this._host.requestUpdate();
  }

  /**
   * Select all rows
   */
  selectAllRows(): void {
    this._selectionManager.selectAllRows(this._processedData);
    this._host.requestUpdate();
  }

  /**
   * Deselect all rows
   */
  deselectAllRows(): void {
    this._selectionManager.deselectAllRows();
    this._host.requestUpdate();
  }

  /**
   * Check if a row is selected
   */
  isRowSelected(rowId: string | number): boolean {
    return this._selectionManager.isRowSelected(rowId);
  }

  /**
   * Get current pagination state
   */
  getPaginationState(): PaginationState {
    return this._paginationManager.getPaginationState();
  }

  /**
   * Enable or disable pagination. While disabled every processed row is returned.
   */
  setPaginationEnabled(enabled: boolean): void {
    if (this._paginated === enabled) return;
    this._paginated = enabled;
    this.processData();
  }

  /**
   * Set page
   */
  setPage(page: number): void {
    this._paginationManager.setPage(page);
    this.processData();
  }

  /**
   * Set page size. A new size returns to the first page; the current size is a no-op.
   */
  setPageSize(size: number): void {
    if (this._paginationManager.setPageSize(size)) {
      this.processData();
    }
  }

  /**
   * Go to next page
   */
  nextPage(): void {
    this._paginationManager.nextPage();
    this.processData();
  }

  /**
   * Go to previous page
   */
  previousPage(): void {
    this._paginationManager.previousPage();
    this.processData();
  }

  /**
   * Go to first page
   */
  firstPage(): void {
    this._paginationManager.firstPage();
    this.processData();
  }

  /**
   * Go to last page
   */
  lastPage(): void {
    this._paginationManager.lastPage();
    this.processData();
  }

  /**
   * Get raw data
   */
  getData(): T[] {
    return [...this._data];
  }

  /**
   * Get processed data (filtered, sorted, paginated)
   */
  getProcessedData(): T[] {
    return [...this._processedData];
  }

  /**
   * Update data
   */
  updateData(data: T[]): void {
    this._data = [...data];
    this._selectionManager.initialize();
    this._paginationManager.updateTotalItems(data.length);
    this.processData();
  }
}
