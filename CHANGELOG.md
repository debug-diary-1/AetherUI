# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- `@aetherui-kit/grid` 0.1.0, a new package with one element, `<ae-grid>`: a data grid that renders only the visible rows and columns, so a million rows and hundreds of columns scroll smoothly, and ten million rows stay reachable through scaled scrolling. Columns, formats, filters, grouping, editors and the whole view (sort, filters, column order, widths, pins, visibility, groups and their expansion) are plain JSON that can be saved and restored; sorting, filtering and grouping run in a Worker from 50,000 rows. The package is not published yet. It has:
  - The core: pinned columns, column resizing, multi-column sorting, text, number, date and set filters with a quick filter (number filters compare integers beyond 2^53 exactly, and `top` / `bottom` keep the N largest or smallest values), row selection, and the ARIA grid keyboard model with one tab stop.
  - Column menus and filter UI: every header has a menu (sort, filter, pin, group, hide, auto-size, choose columns, reset) that also opens with Alt+ArrowDown or Shift+F10; a filter panel per column with text, number and date conditions or a list of distinct values with counts; an optional filter row (`filterRow`); column reordering by dragging a header or with Ctrl+Shift+Arrow; and a searchable column chooser. Methods `moveColumn`, `setColumnVisible`, `setColumnPin`, `autoSizeColumns`, `resetColumns`, `openColumnMenu`, `openColumnFilter`, `openColumnChooser`, `closePopups`; events `ae-grid-column-move`, `ae-grid-column-visibility`, `ae-grid-column-pin`.
  - Cell ranges, clipboard and export: Shift with the navigation keys, Shift+click, dragging and Ctrl/⌘+A select rectangles of cells (`grid.ranges`, `ae-grid-range-change`; `cell-selection="none"` turns it off). Ctrl/⌘+C and `grid.copy()` copy them as tab-separated text and an HTML table; Ctrl/⌘+V and `grid.paste()` report typed changes in a cancelable `ae-grid-paste` event. `grid.exportCsv()` and `grid.exportXlsx()` return a `Blob` of the view or the selected ranges, written in slices so a million rows do not freeze the page; `groupRows: true` adds group rows and totals to a copy or an export.
  - Row grouping and aggregation: `group` (one or more levels), a column `aggregate` (`sum`, `avg`, `min`, `max`, `count`, `countDistinct`, `first`, `last`) shown on group rows and on an optional grand-total row (`grandTotal`), groups ordered by key, row count or an aggregate, expand and collapse by method, keyboard (treegrid pattern) and pointer, and group rows reported by `getRow()`. Sums are exact (correctly rounded; BigInt for integers beyond 2^53).
  - Tree data: `tree = { parentField }` shows rows that name their parent row as an expandable hierarchy with the same keyboard model and expansion state as groups.
  - Pivot: `pivot = { rows, columns, values, rowTotals, grandTotal, maxColumns }` shows the filtered rows as a cross table with expandable row groups, one generated column per key combination and value under a multi-row header, optional row totals and a grand-total row. Generated columns have stable ids (`pivot:rows`, `pivot:<keys>:<column>:<aggregate>`, `pivot:total:<column>:<aggregate>`; `getPivotColumns()`) that sorting, widths, pins, ranges, copy and export use; `view.pivot` round-trips, `ae-grid-pivot` reports each result, and the number of generated columns is capped (`maxColumns`, default 1,000).
  - Aggregates: the grand-total row stays visible at the bottom of the viewport; a column menu has an "Aggregate" submenu and the choice is `aggregates` / `view.aggregates`; a group label no longer covers an aggregate of the first column; tree rows with children show the aggregates of their subtree; `tree = { pathField, pathDelimiter }` builds the tree from each row's path.
  - Status bar: `statusBar` shows total, filtered and selected row counts and the count, sum, average, minimum and maximum of the numbers in the selected cells (`ae-grid-status-change`), read in slices and capped at 2,000,000 cells.
  - Cell editing: columns take `editable`, an `editor` description (`text`, `number`, `date`, `boolean` or `select`, with `required`, `min`, `max`, `step`, `maxLength` and `pattern` as data) and `readOnlyField`. One editor opens inside the active cell on Enter, F2, a printable key or a double click. A commit fires the cancelable `ae-grid-cell-edit` event; `editMode="apply"` makes the grid write the value into `data` itself, and then also applies pastes and clears cells with Delete, each as one undo step. `applyEdits()` changes cells from code; Ctrl+Z / Ctrl+Y (or `undo()` / `redo()`) revert and repeat writes. Sorting, filtering, groups and aggregates follow each edit, also at a million rows.
  - Server-side rows: `remote = { rowCount?, blockSize?, maxBlocks?, debounce?, timeout? }` makes the grid ask the page for rows in blocks (`ae-grid-rows-request`, answered with `provideRows()` or `failRows()`), with placeholders while rows load, a bounded block cache, error rows with retry, `refreshRows()`, sorting and filtering delegated to the server, selection by row id across blocks, set-filter values on request (`ae-grid-filter-values-request`, `provideFilterValues()`), and unknown length (infinite scrolling). Ten million declared rows scroll through scaled scrolling.
  - Server-side groups, tree, pivot, pages, row changes and lazy details: `remote` takes `group`, `tree` and `pivot`, and the grid's `pagination` pages a server's rows too. With them the grid asks for one level of groups (or the children of one row) at a time through `ae-grid-rows-request` (`groupKeys`, `parentId`, `pivot`, `page`, …) and shows the server's counts, aggregates, grand total and pivot columns (`groups`, `total`, `pivotColumns` in the answer) with the same group rows, treegrid keyboard and ARIA as its own grouping. `ae-grid-rows-cancel` names requests that need no answer any more. With `pagination` on, a server sends one page at a time (`page`, counted from 1, and `pageSize` in the request), also of a result of unknown length. `applyRowChanges({ add, update, remove, groups })` shows changes in the loaded rows without a request and keeps selection, focus and scroll position; `refreshRows({ groupKeys | parentId })` reads one level again. `detail.remote` loads a row's detail when it is opened, with loading, error and Retry states, a bounded cache (`remoteCache`) and `refreshDetail()`.
  - Master/detail: `detail = { field, columns }` opens a nested `<ae-grid>` under a row, `{ template: 'keyValue', fields }` a read-only list of fields; a toggle column with `aria-expanded`, Enter/Space/F2 and Escape/F6, `setDetailExpanded()`, `isDetailExpanded()`, `getDetailElement()`, the `ae-grid-detail-toggle` event and `view.detailExpanded`. Rows with open details have their own height without disturbing scaled scrolling.
  - Pinned rows: `pinnedRows = { top, bottom }` (row ids or row objects, at most 50 each) keeps rows in view above and below the scrolling rows, aligned with the columns, reachable with the arrow keys, counted in `aria-rowcount`, and saved in `view.pinnedRows`.
  - Column groups: `columnGroups` (nested up to 5 levels, as JSON) draws spanning header cells above the columns, with collapsible groups (`collapsedShows`, `setColumnGroupCollapsed()`, `ae-grid-column-group-toggle`, `view.collapsedColumnGroups`), pinned regions, ARIA row and column spans and keyboard reach from the column headers. The same header rows show the keys of a pivot while one is on display, and `groupHeaders: true` writes either in copies and exports.
  - Row numbers and row moves: `rowNumbers` adds a pinned column with each row's position; `rowDrag` adds drag handles, and a drag or Alt+ArrowUp/ArrowDown fires the cancelable `ae-grid-row-move` (applied to `data` with `editMode="apply"`). Moves are refused, with a message, while the grid sorts, filters, groups, pivots or shows server-side rows.
  - Conditional formatting and tooltips: `column.conditional` marks data cells by rules given as data (`{ when, tone, bold }`, a mark and a description next to the color; with `of`, a rule compares with another column of the row, as in "the tip is at least a fifth of the fare"); `column.tooltip` shows the whole text of a clipped cell on hover and on keyboard focus.
  - Touch: a long press starts a cell range and shows two handles to extend it; wheel and touch move the rows by exactly the scrolled distance under scaled scrolling.
  - Localisation: every text the grid shows or announces is a message. `messages` overrides them by key (with plural variants per locale), `AeGrid.defaultMessages` lists the keys, and nested detail grids use the same texts.
  - Busy indicator: a visible indicator appears when sorting, filtering or grouping takes longer than a moment.
  - Fixes and additions after an independent evaluation: number editors, paste and `applyEdits()` keep integers beyond 2^53 exact and in the kind the column holds; `editor.pattern` is screened in unicode mode and refuses every nested quantifier; grouping or sorting a big-integer column no longer blocks the page; `emptyValues: 'sql'` treats empty text as a value in aggregates and group keys; the filter row follows filters changed from code while focused; XLSX export keeps one cell type per number column, keeps carriage returns and writes outline levels with `groupRows`; `autoColumns` generates columns from the data while `columns` is empty; the set filter searches all distinct values and counts the rows that pass the other filters; repaired tree links are reported (`treeIssues`, `ae-grid-tree-issues`); Ctrl/⌘+X and `cut()` cut cells; a column filter can hold two conditions joined by AND or OR (`kind: 'compound'`); columns take `flex`, and `sizeColumnsToFit()` fits them to the grid; `editor: { kind: 'textarea', rows }` edits text on several lines.
  - Cell context menu, find and notes: a right click, Shift+F10 or a long press on a body cell opens a menu (copy, paste, export, edit, clear, sort, filter by value, group, pin, hide) that `contextMenu` replaces or extends as data, with custom items reported by `ae-grid-context-menu-action`. Ctrl/⌘+F opens a find bar (`find`, `findNext()`, `findPrevious()`, `ae-grid-find`) that searches the displayed text in slices, also at a million rows. `notes` attaches notes to cells, shown on hover and focus and edited with Shift+F2 (`ae-grid-note-change`).
  - Fill handle, batch editing, richer editors and cell renderers: `fillHandle` adds a handle on the selection that copies cells or continues number and date series down, up or across (also Ctrl/⌘+D and Ctrl/⌘+R), as one cancelable `ae-grid-fill` and one undo step. `editBatch` stages what the user changes (`pendingEdits`, `pendingCount`, `ae-grid-pending-change`) until `commitEdits()` (one cancelable `ae-grid-edits-commit`) or `discardEdits()`. Editors gain `richSelect` (search, groups, descriptions, `multiple`, `allowCustom`, choices that depend on another field with `optionsFrom`, choices from the page with `asyncOptions`, `ae-grid-editor-options-request` and `provideEditorOptions()`), `datetime`, `time`, `checkbox`, a calendar dialog for dates, a spinner, `precision`, and percent and currency text; in the editor of a percent column a bare number is a number of percent (`12` stores 0.12). `column.cell` draws values as data: `link`, `badge`, `progress`, `rating`, `boolean`, `image`, `sparkline`, `button` (`ae-grid-cell-action`) or `custom` (renderers registered in code with `AeGrid.registerCellRenderer` and allowed with `allowCustomCells`).
  - Advanced filter: `advancedFilter` is a grid-level expression as JSON (nested AND / OR / NOT groups of column conditions, at most 5 levels and 200 entries), combined with the column filters and the quick filter by AND, evaluated in the Worker, kept in `view` and reported by `ae-grid-filter`. `openAdvancedFilter()` opens a keyboard-operable builder; `advancedFilterBar` shows the filter in words above the header with a field that parses typed expressions such as `[Country] = "Norway" AND ([Total] > 100 OR NOT [Status] blank)` and reports mistakes with their position. `rowFilter = { ids, mode }` keeps or leaves out up to 1,000,000 rows by id: the data-described replacement for a callback filter.
  - Side bar and tool panels: `sideBar` (`true` or `{ panels, open, position }`) adds a collapsible region beside the rows with tabs. The Columns panel is a searchable, windowed tree of the columns (column groups as branches) with show/hide, reordering by Alt+Arrow or dragging, and zones that set the row groups, the aggregates of columns (`ae-grid-aggregate-change`) and, where the grid can pivot, the pivot columns. The Filters panel has a section per filterable column holding the column's filter panel, an indicator for filtered columns, search and "Clear all". The open panel is part of `view`.
  - Calculated columns: `column.formula` (for example `"[price] * [qty] * (1 - [discount])"`) computes a column from the other columns of the row in a small, safe expression language (numbers, text, booleans, `[column]` references, `+ - * / % ^`, comparisons, `AND` / `OR` / `NOT`, and `ROUND`, `FLOOR`, `CEIL`, `ABS`, `MIN`, `MAX`, `IF`, `COALESCE`, `LEN`, `LOWER`, `UPPER`, `TRIM`, `CONCAT`, `LEFT`, `RIGHT`, `MID`, `YEAR`, `MONTH`, `DAY`, `DATEDIFF`, `ISBLANK`) that is parsed and interpreted by the grid and never run as code. The result is a typed column that sorts, filters, groups, aggregates, copies and exports like any other, is computed in the Worker from 50,000 rows, and follows edits of the columns it reads. Mistakes, cycles and formulas over the limits (1,000 characters, 500 parts, 16 columns building on one another, 64 calculated columns in a grid) show a marker such as `#ERROR` or `#CYCLE!`, are listed by `formulaIssues` and reported by `ae-grid-formula-issues`; rows that cannot be computed show `#DIV/0!`, `#VALUE!` or `#NUM!` with an accessible description.
  - Quick slice: a double click on the fill handle fills down to the end of the data beside the selection (`fillDoubleClick`, on by default; `trigger: 'double-click'` in `ae-grid-fill`). The Columns tool panel has a top area with a pivot mode switch, a check box that shows or hides all columns and a button that expands or collapses all column groups. A column filter can be a condition and a value list at once (`{ kind: 'combined', condition, set }`, column key `filterMode`, "Condition and values" in the filter panel, where clearing one part keeps the other). A group level keeps only its first groups with `limit` and `limitScope` (`'level'` is one top-N or bottom-N ranking across all parents). `rowDrop` makes a grid take rows dragged from another grid; one row or all selected rows can be dragged to another grid or to any element of the page, which receives the HTML drag events with the rows as JSON and text, or sent there from the keyboard with Alt+ArrowRight (`ae-grid-row-drag-start`, `ae-grid-row-drop`, `ae-grid-row-drag-end`, all cancelable). `pagination` (`true` or `{ pageSize, page, pageSizes, pager, keepGroups }`) shows the rows a page at a time with a pager under them (page size list, "101–150 of 600", first, previous, next and last, a page field), Alt+PageDown and Alt+PageUp, `getPage()`, `goToPage()`, `ae-grid-page-change`, `view.pagination` and the export scope `'page'`. It is the one paging interface, for local rows and for server-side rows.
  - These features work together: the cell context menu offers notes, fill and the pending edits where those are on; find matches what renderer cells and calculated columns display and the pending values; notes, fill, paste and batch editing treat calculated columns as read-only and renderer columns by their values; pending values feed neither formulas nor filters until the commit; Escape closes the innermost open thing first; Enter (and Space on a button) operates a link or button cell, F2 edits it; and every text of these features that is copied or exported is covered by `guardFormulas`.
  - And with pivot, server-side rows, master/detail and pinned rows: the cell context menu offers on a pivot cell, a group row, the total row and a loaded server row what applies there (`rowKind: 'pivot'`; no menu on rows that are loading), and its Cut item is the real `cut()`; find searches the cells of a pivot and, with server-side rows, the loaded rows (`partial: true`); notes, fill and editing stay off pivot, group, total and unloaded rows; pending edits survive a pivot (a commit is refused while it is shown) and, by row id, a change of the server view (`rejected` reason `'not-loaded'`); calculated columns work as pivot values and in every aggregate, and are empty with a warning when rows are remote; `advancedFilter` and `rowFilter` apply before pivoting and travel in `ae-grid-rows-request`; the side bar's Values and Pivot zones set `aggregates` and `pivot`; pinned rows show renderer labels, calculated and pending values as text; a nested detail grid follows the outer grid's formula guard and empty-value mode. Menus have one submenu mechanism (CSS part `submenu`). See "Not supported together" in the grid README.
  - Charts and sparkline points: `charts` (also `view.charts`) is a list of charts as JSON (`type` `column`, `bar`, `line`, `area`, `pie`, `donut` or `scatter`; `category`, `series`, `aggregate`, `stack`, `order`, `rows`, `source: 'pivot'`, `placement` below, beside or detached) that the grid draws as SVG without a chart library and keeps current through filters, sorts and edits; a million rows are reduced to categories in the Worker. `createChart()` (from the selected cell range or the pivot on display; with `charting`, a Chart submenu of the cell menu), `updateChart()`, `removeChart()`, `getChartData()`, `exportChart()` (SVG, PNG), `focusChart()`, `ae-grid-chart-change` and `ae-grid-chart-render`. Every chart has a legend that switches series, round axis ticks, tooltips, a keyboard path through its points and a data table; series colours are tokens, with patterns under forced colours. The chart code is loaded when a grid first shows a chart. Sparkline cells gain `variant: 'column'` (bars by sign), `points` (first, last, lowest, highest, negative), `axis` and a tooltip per point on hover and with Alt+Arrow keys.
  - The fourth round together: one pager and one `pagination` setting for local rows and for a server (`getPage()`, `goToPage()`, `ae-grid-page-change`, `view.pagination`; `remote.pagination` and the `page` / `pageSize` / `pageInfo` properties are gone, and a server request's `page` counts from 1); one arrangement around the rows (filter bar, side bar, charts beside, status bar, pager, charts below) at any width and in both directions, with a chart beside the rows moving below in a narrow grid; a merged cell ends with the page while files and copies keep the whole cell; a chart draws the view, not the page; the fill handle stands at the corner of a merged cell; an overlay component under `remote` knows that a filter is set; `limit` on a pivot entry is named in a warning; Alt+ArrowRight on a sparkline walks its points also where rows can be sent; and the cell tooltip is readable under forced colours.

- `@aetherui-kit/agent` validates and renders `<ae-grid>` in agent documents: columns (with formats, aggregates and editors), data (row objects or columnar), sort, filters, groups, the grand total, tree data, cell ranges, clipboard options, view and selection are assigned as properties after a check of every key and value. A model may inline at most 200 columns, 5,000 rows and 100,000 cell values, 8 group levels, 64 ranges and 200 options per select editor; cell values are strings of at most 2,000 characters, numbers, booleans or `null`. `@aetherui-kit/grid` is an optional peer that the host registers.
- Agent documents can also describe the newer grid features: `pivot` (sortable by its generated `pivot:` columns), chosen `aggregates`, `columnGroups`, `pinnedRows` (row ids or row objects), `detail` with the `keyValue` template, a tree by `pathField`, column `conditional` rules, `tooltip` and `flex`, the `textarea` editor, compound filters, the view keys `pivot`, `aggregates`, `detailExpanded`, `pinnedRows` and `collapsedColumnGroups`, and the flags `rowNumbers`, `rowDrag`, `statusBar`, `emptyValues` and `autoColumns`. Their limits are the grid's own (8 pivot row groups and columns, 20 values, 1,900 generated columns; 5 levels, 500 groups and 6,000 entries of column groups; 50 pinned rows per band; 100 detail fields; 20 conditional rules; 2 conditions). `remote` and `messages` are host-only and rejected with the reason; the nested grid of `detail` is not available, because the grid builds it without the forced copy guard. `pivot` with `group`, `tree` or `columnGroups`, `detail` with `tree`, and `view` with a separate `pivot`, `aggregates` or (for `view.pinnedRows`) `pinnedRows` are `conflicting-properties`. `ae-grid-pivot`, `ae-grid-detail-toggle`, `ae-grid-column-group-toggle`, `ae-grid-row-move`, `ae-grid-tree-issues` and `ae-grid-cut` can be actions; `ae-grid-status-change`, `ae-grid-rows-request` and `ae-grid-filter-values-request` cannot.
- Agent contract schemas gained `x-maxObjects` and `x-maxListItems` (totals over a whole value), `x-generatedPrefixes` (ids a component generates, exempt from `x-ref`), `anyOf` of required key sets, and a `oneOf` variant for values without the discriminating key; a catalog entry can carry `hostOnly` and a `reason` on a conflict.
- Agent documents follow two later grid changes: a conditional rule may compare a cell with another column of its row (`of: 'fare'` next to one number comparison in `when`), and `sort` is one list for the table and the pivot: 16 keys for the columns of the data and 16 for generated `pivot:` columns, accepted with or without a pivot set, with a generated id of up to 20,000 characters wherever a shown column is named. Contract schemas gained `x-generatedMaxLength`, `x-splitBy` and `dependentSchemas` (narrower property schemas for an object that has a key), each published in standard JSON Schema keywords as well.
- Agent documents can use the `top` and `bottom` number filters: `{ kind: 'number', op: 'top', value: 10 }` keeps the rows with the 10 largest values of a column. `value` is then a whole number from 1 to 1,000,000,000, and the two operators are refused inside a `compound` filter and in `conditional[].when`, where the grid does not take them. Contract schemas gained `if`/`then` in one form for this: narrower property schemas when a property has one of the listed values.
- Editing from agent documents: `editMode: 'request'` (the default) writes nothing and reports `ae-grid-cell-edit` and `ae-grid-paste` as actions; `editMode: 'apply'` is allowed and writes only into the grid's own copy of the document's inline data. An editor `pattern` is screened before the grid compiles it (`unsafe-pattern`). Grids rendered from a document copy with `guardFormulas` on.
- `@aetherui-kit/agent` reports new issue codes for structured properties: `unsafe-key` for `__proto__`, `constructor` and `prototype` keys, `unsafe-pattern` for a regular expression that does not compile in unicode mode or could take long to match, and `duplicate-id` and `unknown-reference` for column ids. It exports the `AgentUiValueSchema` type; catalog properties can carry a `schema`, and a catalog entry `defaults`.
- An action whose event detail was cut to the size limit (5,000 values, 10,000 characters per string) carries `detailTruncated: true`. `ae-grid-render`, `ae-grid-export-progress` and `ae-grid-range-change` cannot be mapped to actions.
- Agent documents can use the grid's cell menu (`contextMenu`, with custom items reported by `ae-grid-context-menu-action`), `find`, `notes`, `fillHandle`, `editBatch`, the editors `richSelect`, `datetime`, `time` and `checkbox` (`options` with descriptions, groups and tones, `allowCustom`, `spinner`, `precision`, `optionsFrom`), the cell renderers `text`, `link`, `badge`, `progress`, `rating`, `boolean`, `image`, `sparkline` and `button`, `advancedFilter` (also in `view`), `advancedFilterBar`, `rowFilter`, `sideBar` and calculated columns (`formula`). Link cells must resolve to http, https or mailto and image cells show only `data:image` URLs carried by the document (`unsafe-url`); formulas are read with the grid's grammar and limits and bounded by a budget of work over all rows; `cell.kind: "custom"`, `allowCustomCells`, `editor.asyncOptions` and `editor.multiple` are not available. Documents are capped below the grid at 1,000 notes, 10,000 `rowFilter` ids and 1,000 rich-select choices.
- `<ae-grid>` holds its calculated columns against bounds of work and memory before it computes them (a column over them shows `#ERROR` and is listed as `too-expensive`), by an estimate that follows the work it does: a piece cut with `LEFT`, `RIGHT` or `MID` is as long as its count when that is written in the formula, `LEN`, `ISBLANK`, `IF` and `COALESCE` do not count text they do not read, plain text changes case at one step a character and other text at four, and the text of the results is counted in bytes (1,073,741,824 at most: a byte for a character, two in text with characters beyond U+00FF, 16 for a cell) from what the rows hold. Cheap formulas are computed however many rows there are: two columns that take a short piece of a long note are complete in about a second at 1,000,000 rows, and 64 columns that each cut a short piece from a text column are computed at 300,000 rows. A piece that is cut is copied, so it does not keep the text it came from in memory. The bounds stand for measured time and memory: seven seconds to a minute of work in the background, 20 ms for one row at the most, a gigabyte of text.
- The validator of agent documents estimates what the formulas of a grid cost with the grid's own model (`formula-cost.ts`, one file carried word for word by both packages): all calculated columns of a document take at most 500,000,000 steps over its rows (a twentieth of the grid's bound: 0.15 to 1.8 seconds of work on the machine it was measured on, about four at the most), one row of one column at most 2,097,152, the grid's bound, and the text of the calculated columns at most 134,217,728 bytes by the estimate (an eighth of the grid's bound; a change of case and a number written out can make text three times its estimate, and the grid counts the text itself), so a document it accepts is one whose calculated columns the grid computes. `UPPER`, `LOWER` and comparisons count one step for a character of plain text and four in text with characters beyond U+00FF, text written in a formula counts with its length, a number in a text column is as long as it is written, and a calculated column without `type: "text"` reads as a number. A column the grid refuses over rows an application assigned is reported through `ae-grid-formula-issues` with the code `too-expensive`.
- Agent documents can use the grid's fourth round: `pagination` (and `view.pagination`), `charts` and `charting` (and `view.charts`), merged cells (`rowSpan`, `colSpan`), the `combined` filter and `filterMode`, group `limit` and `limitScope`, sparkline `points`, `axis` and `tooltip`, the `exportPdf` and chart items of the cell menu, `rowDrop`, `fillDoubleClick` and the copy options `notes` and `spans`. Their limits are the grid's (a page size of 1,000,000, 20 page sizes, 8 charts of 50 series and 2,000 categories, 8 `within` fields, 20 `colSpan` rules). A chart needs an `id` and, for a chart of the rows, number columns as `series`; its series times its categories may not exceed the 5,000 values at which the grid cuts a chart. `ae-grid-page-change`, the row drag events, `ae-grid-rows-cancel`, the chart events and the cancelable `ae-grid-export-start` cannot be mapped to actions.
- Components a page registers with the grid stay out of agent documents: `editor.kind: "custom"`, `headerCell`, `filterPanel`, a `custom` filter or side bar panel, `content` on a menu item, `statusItems`, `overlays`, every `allowCustom...` switch and the `register...` methods. So do `detail.remote` and the paging names of the earlier draft (`page`, `pageSize`, `pageInfo`, `view.page`, `view.pageSize`, `remote.pagination`). Each is refused with its reason, or with a pointer to `pagination`, instead of as an unknown key: contract schemas gained `x-refusedKeys` and `x-refusedValues`, and a catalog entry `notProperties`.
- The validator of agent documents holds merged cells to the grid's own bound, so that no merged cell of a document is cut: the grid spends at most 262,144 checks on the rows of one merged cell (one per merging column and `within` field, one per `colSpan` rule and `field`, for every row) and shortens the cell beyond that, so a document is refused (`limit-exceeded`) when it has more rows than one merged cell would cover (5,000 rows allow 32 checks a row), and when its columns have more than 4,096 `colSpan` rules and fields. A column with `rowSpan` and `colSpan` is refused (`conflicting-properties`). A grid that takes dropped rows (`rowDrop`) cannot have an image column in a document (`unsafe-url`).
- Agent documents are refused where the grid would ignore what they wrote or draw something else: `view.pagination` without `pagination`, a chart with `source: "pivot"` without a pivot that has rows and values, a `pie` or `donut` with more than one series to draw, `axis: "time"` on a chart type without a time axis or over a column that holds no dates, and `filterByCategory` where a chart does not group all rows. The chart keys `axis` and `filterByCategory` are new. Sparkline keys for points with an x (`xKey`, `yKey`, `xAxis`, `timeZone`) and the options of `exportPdf()` (`font`, `boldFont`, `maxPages`, `tagged`) are refused with a reason. Contract schemas gained `x-notTogether`, a catalog entry `requires`; both are published in the JSON Schema file in standard keywords.
- The charts of an agent document are no longer capped at 10,000 values in all: the grid draws a chart of more than 250 values as one line or shape per series and pages its table, so eight charts of 5,000 values are some 8,300 elements where they were 95,000.
- The validator measures the text a formula reads by adding up the values of the rows, as the grid does, instead of taking every row for the longest value: one long note among thousands of short ones no longer refuses a document.
- `renderAgentUi` throws an `AgentUiValidationError` with the property's path when an element throws while it is created or takes a property, and leaves the container as it was.
- `<ae-grid>` keeps more editor patterns: one its simple count refuses gets the closer analysis the validator uses, so `[a-z0-9]+(-[a-z0-9]+)*`, `\d{1,3}(\.\d{1,3}){3}` and a password rule with lookaheads at the start are no longer ignored.
- `<ae-grid>` reads text as a number in one pass: a long run of digits that is not a number no longer takes time with the square of its length in formulas, cells, pasted text and filter operands.
- `@aetherui-kit/agent/webmcp` shares a rendered grid's `selectedRowIds` and `view` through `aetherui_get_ui_state`.
- `@aetherui-kit/mcp` lists `ae-grid`: `get_component` returns its property schemas, limits and an example document, and `validate_agent_ui` applies them.
- `validateAgentUiJson(text, policy)` in `@aetherui-kit/agent` validates a document that is still JSON text and refuses a huge object or deep nesting before parsing it.
- The `@aetherui-kit/mcp` command reads requests of up to 32 MiB (`AETHERUI_MCP_MAX_REQUEST_BYTES` raises this to at most 256 MiB), answers a larger one with a JSON-RPC error (`data.reason: "too-large"`) and keeps serving, and exits with code 1 when it stops for any reason other than the client closing its input. It used to exit silently with code 0 on a request over 10 MiB.
- `component-catalog.json` (schema version 1.1.0) names the package of every element. The copy inside `@aetherui-kit/core` still lists core elements only.
- `@aetherui-kit/grid` ships its `custom-elements.json`.

### Changed
- `@aetherui-kit/core`: `<ae-pagination>` reads `currentPage`, `totalPages` and `siblingCount` as whole numbers inside fixed ranges and draws a bounded number of buttons whatever they hold. `siblingCount` is honoured from 0 to 10 (a larger number counts as 10, so the element draws at most 25 page buttons and gaps), `totalPages` from 0 to 9,007,199,254,740,991, and a `currentPage` outside 1 to `totalPages` is shown as the nearest page that exists while the property keeps its value. Previous, next, first and last work from the page that is shown, and without pages next and last are disabled. The buttons drawn for ordinary values are unchanged.
- `@aetherui-kit/core`: `<ae-autocomplete>` reads `maxItems` as a whole number, 0 or more; a fraction counts as the whole number below it and a value that is not a number as the default of 10.
- `@aetherui-kit/agent` gives every numeric property a range, in the validator and in the published JSON schema: `siblingCount` of `ae-pagination` 0 to 10, `totalPages` 0 and `currentPage` 1 to 9,007,199,254,740,991, `duration` of `ae-toast` and the delays of `ae-tooltip` 0 to 2,147,483,647 ms, `maxItems` of `ae-autocomplete` 0 to 10,000 and `minChars` 0 to 1,000, `rows` of `ae-textarea` 1 to 1,000, `minlength` and `maxlength` 0 to 1,000,000, `min` and `max` of `ae-input` and `value` of `ae-progress` within 1e15 of zero (`value` from 0), `step` and the `max` of `ae-progress` greater than 0, `offset` of `ae-popover` within 10,000 pixels of zero, `indentSize` of `ae-treeview` 0 to 1,000 pixels, and `editor.step` of a grid column at most 1e15. A number outside its range is rejected with `limit-exceeded` and a message that names the range; a fraction where a whole number is expected with `invalid-property`. Documents that used a negative length, a fractional count or a number beyond these ranges were accepted before and are refused now.
- `@aetherui-kit/agent` limits every piece of text and every object in a document, for all components: 200 characters for a node `id`, a `slot`, an action identifier, a property that holds ids and a key inside a JSON property; 20,000 for a text child or text property; 200,000 characters of node text per document; 1,000 keys per object; 100 issues per document (`limit-exceeded`). Policy limits that are not whole numbers of at least 1 fall back to the defaults and are capped at 10,000 nodes and 64 levels.
- `@aetherui-kit/agent` requires ids to start with a letter, to continue with letters, digits, `_` or `-`, and to be unique within a document (`invalid-node`, `duplicate-id`). **Rendered DOM ids now carry a prefix** (`aeui-<n>-`, returned as `idPrefix`; `idPrefix: ''` restores the old behaviour), and id references between elements of the document are rewritten to match, so a document cannot collide with host ids or define globals. Actions and WebMCP state still report the document's ids.
- `validateAgentUi` returns a frozen plain copy of the document, read once, and `renderAgentUi` renders from that copy with values of their own for each element. A grid in `editMode: 'apply'` therefore no longer writes into the object passed to `renderAgentUi`; read `element.data`. A property that throws when read is reported as an issue.
- `@aetherui-kit/agent` rejects a grid document that sets the same thing in `view` and as a separate property: `view.sort` with `sort`, and likewise `filters`, `quickFilter`, `group`, `grandTotal`, `pivot`, `aggregates` and `pinnedRows`, `view.selection` with `selectedRowIds`, or `view.ranges` with `ranges` (`conflicting-properties`). A separate property next to a `view` that does not carry that key, even an empty one, is accepted and applied after the view; column ids that start with `ae-grid:` or `pivot:` (`reserved-id`); and a `locale`, `currency` or `timeZone` that `Intl` does not accept. The pattern screen allows two open-ended repetitions that could trade characters instead of three; repetitions that end at a literal they cannot match, as in `\w+@\w+\.\w+`, are not counted.
- `@aetherui-kit/agent` bounds a whole document: all property values together hold at most 250,000 strings, numbers, booleans and nulls (`maxValues` in the policy, at most 5,000,000), so many large grids in one document are refused before anything is drawn. A list in a property without a schema holds the documented 10,000 items, and a list typed `string[]` holds text only.
- Every length limit of `@aetherui-kit/agent` counts characters as JSON Schema does, in Unicode code points, so the validator and `agent-ui.schema.json` agree on text with characters outside the basic plane.
- Core option lists and patterns have schemas of their own (`packages/core/agent-contract.mjs`): the `options` of `ae-select` and `ae-autocomplete`, the `items` of `ae-combo`, the `data` of `ae-treeview` and the `pattern` of `ae-input`. An entry of the wrong shape, such as an object where a label is expected, is `invalid-property` instead of an error in the page. Next to a `pattern`, the `value` and the `defaultValue` of an `ae-input` in a document have at most 256 characters each.
- The pattern screen of `@aetherui-kit/agent` accepts more: a second estimate knows when the next character decides a choice, so `a*b*c*`, a repeated group such as `[a-z0-9]+(-[a-z0-9]+)*` or `(\d{1,3}\.){3}\d{1,3}`, alternatives that start differently and lookaheads at the start pass. Of 124 everyday validation patterns kept as a test fixture, 2 are refused (`.+@.+\..+` and `\S+@\S+\.\S+`, three repetitions that can trade characters). A grid editor still takes only what `<ae-grid>` itself keeps, which leaves 21 of them refused there. For `ae-input` a class that holds `&&` or `--` is refused, because browsers compile the pattern with the `v` flag and read them as set operations.
- `agent-ui.schema.json` says in standard keywords what the validator's own keywords mean wherever JSON Schema can (unsafe field names, reserved prefixes, numeric text, prototype keys, an `id` set twice, text limits that depend on another property) and lists the remaining validator-only rules under `x-validatorOnly`; a generated test compares both on documents built from the schema.
- `@aetherui-kit/mcp` stops reading requests while more than 16 MiB of answers wait to be read by the client, so a client that never reads cannot make the server's memory grow without bound.
- `<ae-grid>` guards a formula behind any Unicode white space or zero-width character in CSV, both clipboard flavours and cut, for cells, headers, header group lines, group row labels and pivot headers.
- `renderAgentUi` assigns properties in catalog order, with the ones a component lists as depending on others last (for `ae-grid`: `view`, `selectedRowIds`, `ranges`), so the order of the keys in a document no longer changes what is rendered.
- `agent-ui.schema.json` closes the `props` and `actions` of every component, so a JSON Schema validator alone rejects unknown properties, unknown or non-action events, reserved ids, conflicting properties and over-long text.
- `ae-datatable` keeps its current page when `data` or `columns` is re-assigned and moves to the last remaining page when that page no longer exists, including after filtering. It used to return to the first page.
- `@aetherui-kit/datatable` no longer lists the `virtualization` keyword, and its README no longer describes server-side data processing or `striped` and `bordered` attributes, none of which exist. `ColumnDef.frozen` is marked deprecated because it was never implemented.

### Fixed
- `@aetherui-kit/grid`: the README's section on custom cell editors named a separate "edit request" event next to `ae-grid-cell-edit`. The grid has no such event: the one cancelable event of an edit is `ae-grid-cell-edit`, and the text says so now. A grid test that listened for the name listens for the real event. The table of events and the catalog list the same 47 events, which a test holds; the sixteen a document cannot map to an action are listed with `action: false`.
- `@aetherui-kit/agent`: a key that the grid's contract explains for the whole element is explained wherever a document writes it. An option of the export methods (`font`, `boldFont`, `maxPages`, `tagged`, `signal`, `downloadFileName`) inside `pagination`, the view, a column, a chart or any other object of a grid document was refused as a bare unknown key; it now carries the reason the same option gets as a property of the grid. The same holds for the methods that register components, the names `page`, `pageSize` and `pageInfo`, and the properties only the page sets (`remote`, `messages` and the `allowCustom…` switches). So do the keys of one object that are keys of nothing else in a grid: `headerCell`, `filterPanel`, `asyncOptions`, `remoteCache`, and a sparkline's `xKey`, `yKey` and `xAxis` (with `timeZone` in a cell of another kind).
- `@aetherui-kit/agent`: the bound on merged cells counts the columns the grid lays out, as the grid does, instead of every column of the document. A column that is hidden (`hidden: true`, or listed in `view.hidden`) or left out by a folded column group (`view.collapsedColumnGroups`) no longer counts, so a document whose hidden columns carry `colSpan` rules or `rowSpan` is accepted where the grid draws it as written. With a `pivot` every column still counts. When the user shows such a column later, the grid applies its own bound to the new layout: one merged cell covers fewer rows, or the `colSpan` of the columns beyond 4,096 rules is ignored, with one console warning.
- `@aetherui-kit/core`: a `<ae-toast>` `duration` and a `<ae-tooltip>` `hoverDelay` or `hideDelay` above 2,147,483,647 ms (the longest delay a browser timer keeps) no longer runs at once: the toast closed immediately and the tooltip showed without a delay. Such a number now counts as 2,147,483,647.
- `@aetherui-kit/core`: a negative `maxItems` on `<ae-autocomplete>` dropped entries from the end of the list instead of showing none, and `NaN` hid every entry; `<ae-progress>` showed a width and label of `NaN` for 0 of 0.
- `@aetherui-kit/datatable`: a fractional `pageSize` below 1 drew empty pages and an endless `pageSize` drew no rows and a first row of `NaN`. The page size is read as a whole number of rows, at least 1 when positive.
- `ae-datatable` renders every row when `paginated` is off. It used to show only the first 10 rows with no page controls to reach the rest.
- `ae-datatable` honours `page-size` when it is set before `data`, and keeps it when `data` is re-assigned instead of returning to 10.
- The `ae-datatable` page footer follows filtering and page size changes instead of showing the counts from the last data assignment.

## [0.4.1] - 2026-12-17

Releases `@aetherui-kit/core`, `@aetherui-kit/agent`, and `@aetherui-kit/mcp` at 0.4.1; `@aetherui-kit/accordion`, `@aetherui-kit/tokens`, and `@aetherui-kit/datatable` are unchanged at their published versions.

### Changed
- `@aetherui-kit/agent` requires `@aetherui-kit/core` `^0.4.1`.
- `@aetherui-kit/mcp` depends on `@modelcontextprotocol/server` 2.5.0.

### Fixed
- `ae-popover` closes on Escape, as documented, and returns focus to the trigger when focus was in its content. Inside a modal, drawer, or another popover, only the innermost one closes.
- `ae-button` passes `aria-label` and `aria-labelledby` from its host to its inner button, so icon-only buttons have an accessible name.

## [0.4.0] - 2026-12-16

Releases `@aetherui-kit/core`, `@aetherui-kit/accordion`, `@aetherui-kit/agent`, and `@aetherui-kit/mcp` at 0.4.0 and `@aetherui-kit/tokens` at 0.2.0; `@aetherui-kit/datatable` is unchanged at its published version.

### Added
- `@aetherui-kit/tokens` light and dark themes define the `--ae-autocomplete-*` tokens.
- `ae-button` passes `aria-expanded` and `aria-haspopup` from its host to its inner button.
- `ae-popover` accepts `aria-label` as the accessible name of its content, which defaults to the trigger text.

### Changed
- `ae-tab` and `ae-tab-panel` carry the `tab` and `tabpanel` roles on their hosts. `ae-tab` takes focus on its host, so `document.activeElement` is the `ae-tab`; its `tab` part is a `div` instead of a `button`. `ae-tabs` manages `tabindex` on its tabs; `data-tabindex` and the internal `internalTabIndex` property are gone.
- `ae-popover` sets `aria-expanded` and `aria-haspopup` on the slotted trigger, and its `trigger` part is no longer a tab stop. A plain trigger that cannot receive focus becomes a button that Enter or Space activates; a custom element trigger must be focusable itself.
- `ae-breadcrumb-item` carries the `listitem` role on its host, and `aria-current` moved from the `base` part to the `link` part. The `list` and `base` parts are no longer `ol` and `li` elements.
- Badge `success`, `warning`, `danger`, `error`, and `info` colors in both themes, the matching light outline colors, the dark `primary` badge, and the dark active pagination page are darker to reach a 4.5:1 text contrast.
- `@aetherui-kit/accordion` and `@aetherui-kit/agent` require `@aetherui-kit/core` `^0.4.0`.

### Fixed
- `ae-autocomplete` text is readable in the dark theme.
- `ae-autocomplete` exposes its list, the highlighted option, option groups, and disabled options to assistive technology.
- `ae-tabs` leaves keys pressed inside a panel to the panel content, moves from the focused tab in manual activation, keeps working after being moved in the document, and generates ids that stay unique when several tab sets share a page.
- `ae-treeview` no longer exposes a `tree` without items while empty or loading.

## [0.3.0] - 2026-12-16

Releases `@aetherui-kit/core`, `@aetherui-kit/accordion`, `@aetherui-kit/agent`, and `@aetherui-kit/mcp` at 0.3.0; `@aetherui-kit/tokens` and `@aetherui-kit/datatable` are unchanged at their published versions.

### Changed
- `ae-switch` takes focus on its host, which carries the switch role, and no longer delegates focus to its inner input. The inner `input` part is inert and only mirrors state for styling. An enabled switch sets `tabindex="0"` unless one is provided.
- `ae-checkbox` takes focus on its host, which carries the checkbox role, and no longer delegates focus to its inner input. `document.activeElement` is the `ae-checkbox`; the inner `input` part is inert and only mirrors state for styling. An enabled checkbox sets `tabindex="0"` unless one is provided.
- `@aetherui-kit/accordion` and `@aetherui-kit/agent` require `@aetherui-kit/core` `^0.3.0`.

### Fixed
- `ae-switch` no longer exposes two nested switch controls (host and inner input), which failed the axe `nested-interactive` rule.
- `ae-checkbox` no longer exposes a focusable `aria-hidden` input, which failed the axe `aria-hidden-focus` and `nested-interactive` rules.

## [0.2.0] - 2026-12-15

Releases `@aetherui-kit/core`, `@aetherui-kit/accordion`, `@aetherui-kit/agent`, and `@aetherui-kit/mcp` at 0.2.0; `@aetherui-kit/tokens` and `@aetherui-kit/datatable` are unchanged at their published versions.

### Added
- `ae-radio-group` implements the WAI-ARIA radio group keyboard pattern. The group is a single tab stop on the checked radio, or the first enabled radio when none is checked. Arrow keys, Home, and End move focus and selection, wrap at the ends, and skip disabled radios.
- Experimental `@aetherui-kit/agent/webmcp` subpath: `registerAgentUiTools` registers WebMCP tools that let an in-browser agent list the allowed components and render validated documents into a host surface. Documents that fail validation leave the surface unchanged and return their issues. With `shareState` and `shareActions`, hosts can let the agent read component values and wait for user actions.

### Changed
- `ae-radio` takes focus on its host, which carries the radio role, and no longer delegates focus to its inner input. `document.activeElement` is the `ae-radio`; the inner `input` part is inert and only mirrors state for styling. Style the focus ring from the host instead of `::part(input)`.
- A standalone enabled `ae-radio` sets `tabindex="0"` unless one is provided. Inside a group, `ae-radio-group` manages the `tabindex` of its radios and overrides any value set there.
- `@aetherui-kit/accordion` and `@aetherui-kit/agent` require `@aetherui-kit/core` `^0.2.0`.

### Fixed
- Setting `value`, `name`, or `disabled` on `ae-radio-group` from script updates its radios.
- A radio disabled on its own stays disabled inside an enabled `ae-radio-group`.
- `ae-alert` documents its default and `icon` slots, so the component catalog, `llms-full.txt`, and agent tools describe where alert content goes.
- `registerAgentUiTools` reports WebMCP registration only when tools were registered.

### Security
- `@aetherui-kit/mcp` depends on `@modelcontextprotocol/server` 2.3.1 and `zod` `^4.6.6`, clearing high-severity advisories in the earlier versions.

## [0.1.1] - 2026-09-26

Releases `@aetherui-kit/tokens@0.1.1` only; the other packages are unchanged at their published versions.

### Fixed
- `@aetherui-kit/tokens/minimal.css` is exported, so the documented minimal theme import resolves in bundlers.

### Changed
- The publish workflow skips package versions already on npm, so a tag releases only packages with new versions and a rerun after a partial failure publishes only the missing ones.

## [0.1.0] - 2026-09-26

### Changed
- Package names, imports, and installation examples now use the owned `@aetherui-kit` npm scope.
- Removed internal controllers and DataTable utilities from public exports; core subpaths are explicitly enumerated.
- Isolated registry consumer checks from the OIDC publishing job and preserved host content in the agent example.
- Documented a runnable Vite-based vanilla example and the first-publication workflow.

### Fixed
- Tooltips stay anchored with absolute or fixed positioning, follow layout changes, and remain readable without theme tokens.
- Repeated core imports across independent bundles reuse registered custom elements.
- Toast subpath helpers remain available in production bundles; alert registration is synchronous.
- DataTable selection uses consistent keys and mode settings; accessible names and resize values track updates.
- Textareas revalidate when readonly or disabled constraints change.
- Input validity updates when native constraints change; empty named inputs and textareas remain in form submission.
- Agent node limits count text children and reject unknown document and node fields before rendering.
- GitHub Pages uploads Storybook from its actual build directory and requires complete site artifacts.
- Patched the docs dependency on `postcss-selector-parser` for GHSA-w9m9-85wc-3x92.

### Added
- **`@aetherui-kit/agent`** - validated JSON UI documents rendered to AetherUI
  components, for LLM-generated interfaces
- **`@aetherui-kit/mcp`** - MCP server exposing the component catalog and the same
  semantic validation to agent hosts
- Generated machine-readable artifacts published with the docs: `llms.txt`,
  `component-catalog.json`, `agent-ui.schema.json`, and React 19 JSX types
- Visual regression testing with Chromatic
- Release gates: coverage thresholds, cross-browser runs (Chromium/Firefox/
  WebKit), Storybook interaction tests, Playwright e2e, package-contents
  checks, generated-artifact drift detection, agent evals, and production
  dependency audit
- npm publishing workflow using Trusted Publishing (OIDC) with provenance attestations; the initial 0.1.0 packages were published locally, without provenance
- Initial release of AetherUI component library
- Core components:
  - **Button** - Primary action trigger with variants (primary, secondary, ghost) and sizes
  - **Modal** - Dialog overlay with focus management and accessibility
  - **Dropdown** - Context menu with keyboard navigation and positioning
  - **Accordion** - Expandable sections with multiple/single expansion modes
  - **Tabs** - Tab navigation with horizontal/vertical orientations
  - **Checkbox** - Boolean input with checked/unchecked/indeterminate states
  - **Radio** - Mutually exclusive selection with radio groups
  - **Alert** - Status messages with info/warning/error/success variants
  - **Tooltip** - Information overlay with configurable positioning
  - **Toast** - Temporary notifications with queue system and auto-dismiss
  - **TreeView** - Hierarchical data display with expand/collapse
  - **Combo** - Combo box with filtering and keyboard navigation
  - **Autocomplete** - Auto-completing input with custom matching
- Design token system (`@aetherui-kit/tokens`)
- Tree-shakeable component architecture
- Comprehensive TypeScript support with strict mode
- Shadow DOM encapsulation for all components
- Keyboard interactions and ARIA semantics covered by browser tests; verify accessibility with application content and styling
- Extensive JSDoc documentation
- Storybook integration for component showcase
- Component tests with Web Test Runner, Node package tests, and Playwright consumer tests
- Turborepo monorepo with cached package builds
- GitHub Actions CI/CD
- Documentation site with Astro and Starlight

### Infrastructure
- Turborepo setup with pnpm workspaces
- Vite build system with optimized bundles
- Browser, package, and consumer regression tests
- oxlint and oxfmt code quality tools
- Husky pre-commit hooks
- GitHub issue and PR templates
- Comprehensive development standards (STANDARDS.md)

### Documentation
- Getting started guide
- Component API documentation
- Architecture Decision Records (ADRs)
- Contributing guidelines
- Testing guidelines
- Memory-optimized testing strategies

---

## Release Notes Format

### Types of Changes
- `Added` for new features
- `Changed` for changes in existing functionality
- `Deprecated` for soon-to-be removed features
- `Removed` for now removed features
- `Fixed` for any bug fixes
- `Security` in case of vulnerabilities

### Version History Links
[unreleased]: https://github.com/debug-diary-1/AetherUI/compare/v0.4.1...HEAD
[0.4.1]: https://github.com/debug-diary-1/AetherUI/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/debug-diary-1/AetherUI/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/debug-diary-1/AetherUI/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/debug-diary-1/AetherUI/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/debug-diary-1/AetherUI/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/debug-diary-1/AetherUI/releases/tag/v0.1.0
