# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- `@aetherui-kit/grid` 0.1.0, a new package with one element, `<ae-grid>`: a data grid that renders only the visible rows and columns, so a million rows and hundreds of columns scroll smoothly, and ten million rows stay reachable through scaled scrolling. Columns, formats, filters, grouping, editors and the whole view (sort, filters, column order, widths, pins, visibility, groups and their expansion) are plain JSON that can be saved and restored; sorting, filtering and grouping run in a Worker from 50,000 rows. The package is not published yet. It has:
  - The core: pinned columns, column resizing, multi-column sorting, text, number, date and set filters with a quick filter (number filters compare integers beyond 2^53 exactly), row selection, and the ARIA grid keyboard model with one tab stop.
  - Column menus and filter UI: every header has a menu (sort, filter, pin, group, hide, auto-size, choose columns, reset) that also opens with Alt+ArrowDown or Shift+F10; a filter panel per column with text, number and date conditions or a list of distinct values with counts; an optional filter row (`filterRow`); column reordering by dragging a header or with Ctrl+Shift+Arrow; and a searchable column chooser. Methods `moveColumn`, `setColumnVisible`, `setColumnPin`, `autoSizeColumns`, `resetColumns`, `openColumnMenu`, `openColumnFilter`, `openColumnChooser`, `closePopups`; events `ae-grid-column-move`, `ae-grid-column-visibility`, `ae-grid-column-pin`.
  - Cell ranges, clipboard and export: Shift with the navigation keys, Shift+click, dragging and Ctrl/⌘+A select rectangles of cells (`grid.ranges`, `ae-grid-range-change`; `cell-selection="none"` turns it off). Ctrl/⌘+C and `grid.copy()` copy them as tab-separated text and an HTML table; Ctrl/⌘+V and `grid.paste()` report typed changes in a cancelable `ae-grid-paste` event. `grid.exportCsv()` and `grid.exportXlsx()` return a `Blob` of the view or the selected ranges, written in slices so a million rows do not freeze the page; `groupRows: true` adds group rows and totals to a copy or an export.
  - Row grouping and aggregation: `group` (one or more levels), a column `aggregate` (`sum`, `avg`, `min`, `max`, `count`, `countDistinct`, `first`, `last`) shown on group rows and on an optional grand-total row (`grandTotal`), groups ordered by key, row count or an aggregate, expand and collapse by method, keyboard (treegrid pattern) and pointer, and group rows reported by `getRow()`. Sums are exact (correctly rounded; BigInt for integers beyond 2^53).
  - Tree data: `tree = { parentField }` shows rows that name their parent row as an expandable hierarchy with the same keyboard model and expansion state as groups.
  - Cell editing: columns take `editable`, an `editor` description (`text`, `number`, `date`, `boolean` or `select`, with `required`, `min`, `max`, `step`, `maxLength` and `pattern` as data) and `readOnlyField`. One editor opens inside the active cell on Enter, F2, a printable key or a double click. A commit fires the cancelable `ae-grid-cell-edit` event; `editMode="apply"` makes the grid write the value into `data` itself, and then also applies pastes and clears cells with Delete, each as one undo step. `applyEdits()` changes cells from code; Ctrl+Z / Ctrl+Y (or `undo()` / `redo()`) revert and repeat writes. Sorting, filtering, groups and aggregates follow each edit, also at a million rows.
  - Cell context menu, find and notes: a right click, Shift+F10 or a long press on a body cell opens a menu (copy, paste, export, edit, clear, sort, filter by value, group, pin, hide) that `contextMenu` replaces or extends as data, with custom items reported by `ae-grid-context-menu-action`. Ctrl/⌘+F opens a find bar (`find`, `findNext()`, `findPrevious()`, `ae-grid-find`) that searches the displayed text in slices, also at a million rows. `notes` attaches notes to cells, shown on hover and focus and edited with Shift+F2 (`ae-grid-note-change`).
  - Fill handle, batch editing, richer editors and cell renderers: `fillHandle` adds a handle on the selection that copies cells or continues number and date series down, up or across (also Ctrl/⌘+D and Ctrl/⌘+R), as one cancelable `ae-grid-fill` and one undo step. `editBatch` stages what the user changes (`pendingEdits`, `pendingCount`, `ae-grid-pending-change`) until `commitEdits()` (one cancelable `ae-grid-edits-commit`) or `discardEdits()`. Editors gain `richSelect` (search, groups, descriptions, `multiple`, `allowCustom`, choices that depend on another field with `optionsFrom`, choices from the page with `asyncOptions`, `ae-grid-editor-options-request` and `provideEditorOptions()`), `datetime`, `time`, `checkbox`, a calendar dialog for dates, a spinner, `precision`, and percent and currency text; in the editor of a percent column a bare number is a number of percent (`12` stores 0.12). `column.cell` draws values as data: `link`, `badge`, `progress`, `rating`, `boolean`, `image`, `sparkline`, `button` (`ae-grid-cell-action`) or `custom` (renderers registered in code with `AeGrid.registerCellRenderer` and allowed with `allowCustomCells`).
  - Advanced filter: `advancedFilter` is a grid-level expression as JSON (nested AND / OR / NOT groups of column conditions, at most 5 levels and 200 entries), combined with the column filters and the quick filter by AND, evaluated in the Worker, kept in `view` and reported by `ae-grid-filter`. `openAdvancedFilter()` opens a keyboard-operable builder; `advancedFilterBar` shows the filter in words above the header with a field that parses typed expressions such as `[Country] = "Norway" AND ([Total] > 100 OR NOT [Status] blank)` and reports mistakes with their position. `rowFilter = { ids, mode }` keeps or leaves out up to 1,000,000 rows by id: the data-described replacement for a callback filter.
  - Side bar and tool panels: `sideBar` (`true` or `{ panels, open, position }`) adds a collapsible region beside the rows with tabs. The Columns panel is a searchable, windowed tree of the columns (column groups as branches) with show/hide, reordering by Alt+Arrow or dragging, and zones that set the row groups, the aggregates of columns (`ae-grid-aggregate-change`) and, where the grid can pivot, the pivot columns. The Filters panel has a section per filterable column holding the column's filter panel, an indicator for filtered columns, search and "Clear all". The open panel is part of `view`.
  - Calculated columns: `column.formula` (for example `"[price] * [qty] * (1 - [discount])"`) computes a column from the other columns of the row in a small, safe expression language (numbers, text, booleans, `[column]` references, `+ - * / % ^`, comparisons, `AND` / `OR` / `NOT`, and `ROUND`, `FLOOR`, `CEIL`, `ABS`, `MIN`, `MAX`, `IF`, `COALESCE`, `LEN`, `LOWER`, `UPPER`, `TRIM`, `CONCAT`, `LEFT`, `RIGHT`, `MID`, `YEAR`, `MONTH`, `DAY`, `DATEDIFF`, `ISBLANK`) that is parsed and interpreted by the grid and never run as code. The result is a typed column that sorts, filters, groups, aggregates, copies and exports like any other, is computed in the Worker from 50,000 rows, and follows edits of the columns it reads. Mistakes, cycles and formulas over the limits (1,000 characters, 500 parts, 16 columns building on one another, 64 calculated columns in a grid) show a marker such as `#ERROR` or `#CYCLE!`, are listed by `formulaIssues` and reported by `ae-grid-formula-issues`; rows that cannot be computed show `#DIV/0!`, `#VALUE!` or `#NUM!` with an accessible description.

  - These features work together: the cell context menu offers notes, fill and the pending edits where those are on; find matches what renderer cells and calculated columns display and the pending values; notes, fill, paste and batch editing treat calculated columns as read-only and renderer columns by their values; pending values feed neither formulas nor filters until the commit; Escape closes the innermost open thing first; Enter (and Space on a button) operates a link or button cell, F2 edits it; and every text of these features that is copied or exported is covered by `guardFormulas`.
### Changed
- `ae-datatable` keeps its current page when `data` or `columns` is re-assigned and moves to the last remaining page when that page no longer exists, including after filtering. It used to return to the first page.
- `@aetherui-kit/datatable` no longer lists the `virtualization` keyword, and its README no longer describes server-side data processing or `striped` and `bordered` attributes, none of which exist. `ColumnDef.frozen` is marked deprecated because it was never implemented.

### Fixed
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
