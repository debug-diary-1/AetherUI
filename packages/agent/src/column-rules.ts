/**
 * Rules between the columns of a component and its rows, which no schema of one property can
 * say: a calculated column names other columns, and a column that draws its values as links or
 * images reads addresses out of the rows. A component declares them in its contract
 * (`columnRules`); they run once every property is well-formed on its own, so a formula here
 * has already been read once (`x-formula`).
 *
 * The values here are the validator's frozen copies: plain JSON, read as own properties.
 */
import { checkChartRules } from './chart-rules.js';
import { checkFormula } from './formula-check.js';
import {
  formulaBudget,
  formulaColumnCost,
  formulaWork,
  plainText,
  DOCUMENT_FORMULA_TEXT,
  SCALAR_LENGTH,
  scalarSize,
} from './formula-cost.js';
import type { FormulaColumnCost, FormulaShape, FormulaSize } from './formula-cost.js';
import { segment } from './limits.js';
import type { AgentUiColumnRules, AgentUiValidationIssue } from './types.js';

type Report = (path: string, code: AgentUiValidationIssue['code'], message: string) => void;
type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const own = (value: unknown, key: string): unknown =>
  isObject(value) && Object.hasOwn(value, key) ? value[key] : undefined;

const UNSAFE_PARTS = new Set(['__proto__', 'constructor', 'prototype']);
/** A base no document can name, so that a relative address resolves like one of the page. */
const BASE = 'https://page.invalid/';
const LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);
const MAX_ADDRESS = 2048;
const DATA_IMAGE = /^data:image\/(?:png|jpeg|gif|webp|avif);base64,[A-Za-z0-9+/]+={0,2}$/;
const PLACEHOLDER = /\{([^{}]{1,200})\}/g;
/** What a link template may begin with: a literal scheme, or the start of a relative address. */
const TEMPLATE_START = /^(?:https?:\/\/|mailto:|\/(?!\/)|\.\.?\/|[?#])/i;

/** Whether an address is one a link may point to: http, https or mailto once resolved. */
export function isLinkAddress(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed === '') return true;
  if (trimmed.length > MAX_ADDRESS) return false;
  try {
    return LINK_PROTOCOLS.has(new URL(trimmed, BASE).protocol);
  } catch {
    return false;
  }
}

/** Whether an address is a small bitmap carried in the document itself. */
export function isInlineImage(text: string): boolean {
  const trimmed = text.trim();
  return trimmed === '' || DATA_IMAGE.test(trimmed);
}

/**
 * Why a link template is refused, or `''`. The scheme has to be written out: a value is
 * percent-encoded before it fills a placeholder, which keeps `:` and `/` out of it but not
 * letters, so `{a}:{b}` could spell any scheme.
 */
export function linkTemplateProblem(template: string): string {
  if (!TEMPLATE_START.test(template)) {
    return 'A link template must begin with "https://", "http://", "mailto:", or as a relative address ("/", "./", "../", "?" or "#"), written out before the first placeholder.';
  }
  let unsafe = '';
  const filled = template.replace(PLACEHOLDER, (_match, field: string) => {
    if (field.split('.').some((part) => UNSAFE_PARTS.has(part))) unsafe = field;
    return 'x';
  });
  if (unsafe) return `The placeholder {${unsafe.slice(0, 40)}} names a field that is not allowed.`;
  if (/[{}]/.test(filled)) return 'A placeholder is a field name in braces, such as {id}.';
  return isLinkAddress(filled)
    ? ''
    : 'The template does not resolve to an http, https or mailto address.';
}

interface Column {
  readonly index: number;
  readonly id: string;
  readonly field: string;
  readonly value: Json;
}

/** Reads one field of every inline row and of every pinned row object. */
function eachValue(
  props: Json,
  rules: AgentUiColumnRules,
  path: string,
  field: string,
  visit: (value: unknown, at: string) => boolean,
): void {
  for (const name of rules.rows) {
    const rows = own(props, name);
    const at = segment(path, name);
    if (Array.isArray(rows)) {
      for (let index = 0; index < rows.length; index += 1) {
        if (!visit(own(rows[index], field), segment(`${at}[${index}]`, field))) return;
      }
    } else {
      const values = own(own(rows, 'columns'), field);
      if (!Array.isArray(values)) continue;
      for (let index = 0; index < values.length; index += 1) {
        if (!visit(values[index], `${segment(`${at}.columns`, field)}[${index}]`)) return;
      }
    }
  }
  for (const [name, bands] of Object.entries(rules.rowObjects ?? {})) {
    for (const band of bands) {
      const rows = own(own(props, name), band);
      if (!Array.isArray(rows)) continue;
      for (let index = 0; index < rows.length; index += 1) {
        const at = segment(`${segment(path, name)}.${band}[${index}]`, field);
        if (!visit(own(rows[index], field), at)) return;
      }
    }
  }
}

/** How many rows the document itself carries; 0 when the application assigns them. */
function inlineRows(props: Json, rules: AgentUiColumnRules): number {
  let count = 0;
  for (const name of rules.rows) {
    const rows = own(props, name);
    if (Array.isArray(rows)) count += rows.length;
    else {
      const lists = Object.values(
        isObject(own(rows, 'columns')) ? (own(rows, 'columns') as Json) : {},
      );
      const stated = own(rows, 'rowCount');
      count += Math.max(
        typeof stated === 'number' ? stated : 0,
        ...lists.map((values) => (Array.isArray(values) ? values.length : 0)),
      );
    }
  }
  return count;
}

/** Checks the rules a component declares between its columns and its rows. */
type ShownRules = NonNullable<NonNullable<AgentUiColumnRules['spans']>['shown']>;

/**
 * The columns the component lays out, in the order of the document: those the view does not
 * hide and a folded column group does not leave out. This follows the component step by step
 * (`ColumnModel.layout` and the column groups' `suppressed` in `@aetherui-kit/grid`):
 *
 * 1. Columns are put in the view's order: the ids it lists first, then the others as written.
 * 2. A view that lists hidden columns says which columns are hidden, all of them; without such
 *    a list a column is hidden when it says so itself.
 * 3. A group that can be folded and that the view lists as folded keeps the columns it names
 *    for that state, or else its first column that is not hidden; a column must be kept by
 *    every folded group around it. A folded group never loses its only column to a folded
 *    group inside it, and when every column would go, none does.
 *
 * In a layout of other columns (`everyColumnWhen`: a pivot) every column counts, as before.
 */
function shownColumns(props: Json, columns: readonly Column[], rules: ShownRules): Column[] {
  for (const path of rules.everyColumnWhen) {
    let value: unknown = props;
    for (const key of path) value = own(value, key);
    if (isObject(value)) return [...columns];
  }
  const view = own(props, rules.viewKey);
  const byId = new Map<string, Column>();
  for (const column of columns) if (!byId.has(column.id)) byId.set(column.id, column);

  let ordered: Column[] = [...byId.values()];
  const order = own(view, rules.orderKey);
  if (Array.isArray(order)) {
    const seen = new Set<string>();
    const first: Column[] = [];
    for (const id of order) {
      const column = typeof id === 'string' ? byId.get(id) : undefined;
      if (column && !seen.has(column.id)) {
        seen.add(column.id);
        first.push(column);
      }
    }
    ordered = [...first, ...ordered.filter((column) => !seen.has(column.id))];
  }

  const listed = own(view, rules.viewHiddenKey);
  const hidden = Array.isArray(listed) ? new Set<unknown>(listed) : null;
  let shown = ordered.filter((column) =>
    hidden ? !hidden.has(column.id) : own(column.value, rules.hiddenKey) !== true,
  );

  const folded = own(view, rules.foldedKey);
  const groups = own(props, rules.groupsKey);
  if (Array.isArray(folded) && folded.length > 0 && Array.isArray(groups)) {
    const out = foldedAway(shown, groups, new Set<unknown>(folded), rules);
    const rest = shown.filter((column) => !out.has(column.id));
    if (rest.length > 0) shown = rest;
  }
  const kept = new Set(shown);
  // A second column of an id is refused elsewhere; here it counts.
  return columns.filter((column) => kept.has(column) || byId.get(column.id) !== column);
}

interface GroupNode {
  readonly id: string;
  readonly parent: GroupNode | null;
  readonly folds: boolean;
  readonly columns: Set<string>;
  readonly shows: Set<string>;
}

/** Ids of the columns that folded groups leave out, given the columns that are not hidden. */
function foldedAway(
  shown: readonly Column[],
  groups: readonly unknown[],
  folded: ReadonlySet<unknown>,
  rules: ShownRules,
): Set<string> {
  const nodes = new Map<string, GroupNode>();
  const paths = new Map<string, GroupNode[]>();
  const read = (raw: unknown, parent: GroupNode | null): void => {
    if (!isObject(raw)) return;
    const id = own(raw, 'id');
    // The component keeps the first group of an id and the first group a column is listed in.
    if (typeof id !== 'string' || id === '' || nodes.has(id)) return;
    const node: GroupNode = {
      id,
      parent,
      folds: own(raw, rules.foldableKey) === true && folded.has(id),
      columns: new Set(),
      shows: new Set(),
    };
    nodes.set(id, node);
    const children = own(raw, rules.childrenKey);
    for (const child of Array.isArray(children) ? children : []) {
      if (isObject(child)) read(child, node);
      else if (typeof child === 'string' && child !== '' && !paths.has(child)) {
        const path: GroupNode[] = [];
        for (let up: GroupNode | null = node; up; up = up.parent) {
          path.unshift(up);
          up.columns.add(child);
        }
        paths.set(child, path);
      }
    }
    const shows = own(raw, rules.showsKey);
    for (const entry of Array.isArray(shows) ? shows : []) {
      if (typeof entry === 'string' && node.columns.has(entry)) node.shows.add(entry);
    }
  };
  for (const raw of groups) read(raw, null);

  // For each folded group: its first column that is not hidden, and whether one it names is.
  const first = new Map<GroupNode, string>();
  const named = new Set<GroupNode>();
  for (const column of shown) {
    for (const node of paths.get(column.id) ?? []) {
      if (!node.folds) continue;
      if (!first.has(node)) first.set(node, column.id);
      if (node.shows.has(column.id)) named.add(node);
    }
  }
  const out = new Set<string>();
  const kept = new Set<GroupNode>();
  for (const column of shown) {
    const path = paths.get(column.id);
    if (!path) continue;
    let keep = true;
    for (const node of path) {
      if (!node.folds) continue;
      if (named.has(node) ? !node.shows.has(column.id) : first.get(node) !== column.id)
        keep = false;
    }
    if (keep) for (const node of path) kept.add(node);
    else out.add(column.id);
  }
  for (const [node, columnId] of first) if (!kept.has(node)) out.delete(columnId);
  return out;
}

export function checkColumnRules(
  props: Json,
  rules: AgentUiColumnRules,
  path: string,
  report: Report,
): void {
  const list = own(props, rules.columns);
  if (!Array.isArray(list)) {
    // The application supplies the columns: a chart is held to what does not depend on them.
    if (rules.charts) checkChartRules(props, rules.charts, undefined, path, report);
    return;
  }
  const at = segment(path, rules.columns);
  const columns: Column[] = [];
  for (let index = 0; index < list.length; index += 1) {
    const value = list[index];
    if (!isObject(value)) continue;
    const id = own(value, 'id');
    if (typeof id !== 'string') continue;
    const field = own(value, 'field');
    columns.push({ index, id, field: typeof field === 'string' ? field : id, value });
  }
  if (rules.charts) {
    const byId = new Map(columns.map((column) => [column.id, column.value]));
    checkChartRules(props, rules.charts, byId, path, report);
  }

  // ------------------------------------------------------------ merged cells
  const spans = rules.spans;
  if (spans) {
    const number = (value: number): string => value.toLocaleString('en-US');
    // What the component reads for every row: `reads` values to compare a row with the rows
    // around it, `tests` rules and fields to find the cells of the row that span columns.
    let reads = 0;
    let tests = 0;
    let merging = 0;
    let first = -1;
    let over = -1;
    // The component reads the columns it lays out, so the ones the view leaves out cost nothing.
    for (const column of spans.shown ? shownColumns(props, columns, spans.shown) : columns) {
      const rowSpan = own(column.value, spans.rowKey);
      if (rowSpan === true || isObject(rowSpan)) {
        const within = own(rowSpan, spans.withinKey);
        reads += 1 + (Array.isArray(within) ? within.length : 0);
        merging += 1;
        if (first < 0) first = column.index;
      }
      const colSpan = own(column.value, spans.columnKey);
      if (typeof colSpan === 'number') tests += colSpan > 1 ? 1 : 0;
      else if (isObject(colSpan)) {
        const listed = own(colSpan, spans.rulesKey);
        const rules = Array.isArray(listed) ? listed.length : 0;
        const field = own(colSpan, spans.fieldKey);
        // Without a rule and without a field the cells are one column wide: nothing is tested.
        tests += rules + (field === undefined || field === null ? 0 : 1);
      }
      if (over < 0 && tests > spans.maxTests) over = column.index;
    }
    if (over >= 0) {
      report(
        `${at}[${over}].${spans.columnKey}`,
        'limit-exceeded',
        `The columns a grid shows have at most ${number(spans.maxTests)} "${spans.columnKey}" rules and fields in all (a rule counts 1, "${spans.fieldKey}" 1, a number 1); these have ${number(tests)}, and the grid would ignore the "${spans.columnKey}" of this column and of those after it. Use fewer rules.`,
      );
    } else if (merging > 0) {
      // The component halves the rows one merged cell may cover until that many rows cost at
      // most `maxWork`; a run of equal values that is longer goes on in another cell.
      let block = spans.maxRun;
      while (block > 1 && block * (reads + tests) > spans.maxWork) block = Math.floor(block / 2);
      const rows = inlineRows(props, rules);
      // Without inline rows the application assigns them: a cell may have to cover `maxRun`.
      const needed = rows === 0 ? spans.maxRun : Math.min(rows, spans.maxRun);
      if (block < needed) {
        let enough = spans.maxRun;
        while (Math.floor(enough / 2) >= needed) enough = Math.floor(enough / 2);
        report(
          `${at}[${first}].${spans.rowKey}`,
          'limit-exceeded',
          `Columns that merge rows ("${spans.rowKey}") cost the grid ${number(reads + tests)} checks for every row here: ${number(reads)} to compare values (1 for each merging column and each "${spans.withinKey}" field) and ${number(tests)} to test "${spans.columnKey}" rules and fields. With that many a merged cell covers at most ${number(block)} rows, so equal values over more rows would be cut into several cells. ${rows === 0 ? `The application assigns the rows, and a cell covers up to ${number(spans.maxRun)}` : `This document has ${number(rows)} rows`}: use at most ${number(Math.floor(spans.maxWork / enough))} checks for every row, by merging fewer columns or using fewer rules.`,
        );
      }
    }
  }

  // ------------------------------------------------------------ calculated columns
  const formulas = rules.formulas;
  if (formulas) {
    const byId = new Map(columns.map((column) => [column.id, column]));
    const reads = new Map<string, string[]>();
    const shapes = new Map<string, FormulaShape>();
    let calculated = 0;
    let failed = false;
    for (const column of columns) {
      const formula = own(column.value, formulas.key);
      if (typeof formula !== 'string') continue;
      const where = `${at}[${column.index}].${formulas.key}`;
      calculated += 1;
      if (calculated > formulas.maxColumns) {
        report(
          where,
          'limit-exceeded',
          `A document has at most ${formulas.maxColumns} calculated columns.`,
        );
        break;
      }
      const result = checkFormula(formula);
      // A formula that cannot be read was reported where its text was checked ("x-formula").
      if (!result.ok) continue;
      const missing = result.refs.find((ref) => !byId.has(ref));
      if (missing !== undefined) {
        report(
          where,
          'unknown-reference',
          `No column has the id ${JSON.stringify(missing.slice(0, 80))}.`,
        );
        continue;
      }
      reads.set(column.id, result.refs);
      shapes.set(column.id, result.shape);
    }
    // Depth-first over what each calculated column reads: circles, and how far they build up.
    const depth = new Map<string, number>();
    const open = new Set<string>();
    const cyclic = new Set<string>();
    const visit = (id: string, trail: string[]): number => {
      const known = depth.get(id);
      if (known !== undefined) return known;
      const refs = reads.get(id);
      if (!refs) return 0;
      if (open.has(id)) {
        for (const member of trail.slice(trail.indexOf(id))) cyclic.add(member);
        return 0;
      }
      open.add(id);
      trail.push(id);
      let deepest = 0;
      for (const ref of refs) deepest = Math.max(deepest, visit(ref, trail));
      trail.pop();
      open.delete(id);
      depth.set(id, deepest + 1);
      return deepest + 1;
    };
    for (const column of columns) {
      if (!reads.has(column.id)) continue;
      const levels = visit(column.id, []);
      const where = `${at}[${column.index}].${formulas.key}`;
      if (cyclic.has(column.id) || levels > formulas.maxDepth) failed = true;
      if (cyclic.has(column.id)) {
        report(
          where,
          'invalid-property',
          'Calculated columns refer to each other in a circle, or a column refers to itself.',
        );
      } else if (levels > formulas.maxDepth) {
        report(
          where,
          'limit-exceeded',
          `At most ${formulas.maxDepth} calculated columns may build on one another.`,
        );
      }
    }
    // What the formulas cost, held against bounds the way the grid holds them (`calcJudge` in
    // its pipeline, with the estimate of `formula-cost.ts`): a document the grid would refuse
    // to compute is refused here, and so is one over the smaller budget of a document.
    if (!failed && shapes.size > 0 && shapes.size === calculated) {
      let rowCount = inlineRows(props, rules);
      // A document without rows gets them from the application: the budget then covers as many
      // rows as a document could carry, of text of an everyday length.
      const assumed = rowCount === 0;
      if (assumed) rowCount = formulas.assumedRows;
      const assumedLength = (column: Column | undefined): number => {
        const type = own(column?.value, 'type');
        if (type === 'number' || type === 'boolean') return SCALAR_LENGTH;
        return type === 'date' ? 32 : formulas.assumedTextLength;
      };
      // A field as the grid measures it: the longest value and the lengths of all values added
      // up (a number counts as long as it is written out, an empty cell as nothing). Neither
      // is taken below what the grid counts for a column of numbers, so the sizes here are at
      // least the grid's whatever the type of the column. Whether all its text is plain is
      // read from the rows as the grid reads it; text that is only assumed is not.
      const fieldSizes = new Map<string, FormulaSize>();
      const measured = (field: string): FormulaSize => {
        let size = fieldSizes.get(field);
        if (!size) {
          let longest = SCALAR_LENGTH;
          let total = 0;
          let plain = true;
          eachValue(props, rules, path, field, (value) => {
            const written = typeof value === 'string' ? value.length : String(value ?? '').length;
            total += written;
            if (written > longest) longest = written;
            if (plain && typeof value === 'string' && !plainText(value)) plain = false;
            return true;
          });
          size = { longest, total: Math.max(total, SCALAR_LENGTH * rowCount), plain };
          fieldSizes.set(field, size);
        }
        return size;
      };
      // What a column holds: over all rows, and in one row of the longest values.
      const sizes = new Map<string, readonly [FormulaSize, FormulaSize]>();
      // The calculated columns, each after the ones it reads: the order the grid computes in.
      const counted: Column[] = [];
      const costs: FormulaColumnCost[] = [];
      const position = new Map<string, number>();
      const sizeOf = (id: string): readonly [FormulaSize, FormulaSize] => {
        const known = sizes.get(id);
        if (known) return known;
        const column = byId.get(id);
        const shape = shapes.get(id);
        let size: readonly [FormulaSize, FormulaSize];
        if (!shape || !column) {
          const all: FormulaSize = assumed
            ? { longest: assumedLength(column), total: assumedLength(column) * rowCount }
            : measured(column?.field ?? id);
          size = [all, { longest: all.longest, total: all.longest, plain: all.plain }];
        } else {
          const work = formulaWork(shape, rowCount, (ref) => sizeOf(ref)[0]);
          const row = formulaWork(shape, 1, (ref) => sizeOf(ref)[1]);
          // A formula gives numbers unless its column says text, and a number reads as one
          // wherever it is read.
          const text = own(column.value, 'type') === 'text';
          const read: number[] = [];
          for (const ref of reads.get(id) ?? []) {
            const index = position.get(ref);
            if (index !== undefined) read.push(index);
          }
          position.set(id, costs.length);
          counted.push(column);
          costs.push(formulaColumnCost(work, row, rowCount, text, read));
          size = text ? [work, row] : [scalarSize(rowCount), scalarSize(1)];
        }
        sizes.set(id, size);
        return size;
      };
      for (const column of columns) if (shapes.has(column.id)) sizeOf(column.id);
      const verdicts = formulaBudget(costs, {
        steps: formulas.maxWork,
        // Within a third of what the grid holds: it counts the text itself, which can be three
        // times what the estimate takes it for.
        text: DOCUMENT_FORMULA_TEXT,
        row: formulas.maxRowWork,
      });
      // One issue for the document: the first column the bounds stop at. The columns that read
      // it follow from it.
      const stopped = verdicts.findIndex((verdict) => verdict !== 'ok' && verdict !== 'reads');
      if (stopped >= 0) {
        const number = (value: number): string => Math.round(value).toLocaleString('en-US');
        const forRows = assumed
          ? ` for ${number(formulas.assumedRows)} rows the application may assign`
          : '';
        const counting =
          'each value, column, operator and call of a formula counts one step, plus one for every character it reads, joins or keeps; a change of case or a comparison counts four for a character of text with characters beyond U+00FF, a date function a hundred and a cell of text sixteen';
        let message: string;
        if (verdicts[stopped] === 'row') {
          message = `One row of a calculated column takes at most ${number(formulas.maxRowWork)} steps (${counting}); a row of this one takes about ${number(costs[stopped].row)} for the longest text it reads. Use shorter text or a simpler formula.`;
        } else if (verdicts[stopped] === 'work') {
          let total = 0;
          for (const cost of costs) total += cost.steps;
          message = `The calculated columns of a document take at most ${number(formulas.maxWork)} steps over all its rows (${counting}); these take about ${number(total)}${forRows}. Use fewer rows, shorter text or simpler formulas.`;
        } else {
          message = `The calculated columns of a document hold at most ${number(DOCUMENT_FORMULA_TEXT)} bytes of text over all its rows (one for a character, two in text with characters beyond U+00FF, and sixteen for a cell)${forRows}. Use fewer rows or shorter text.`;
        }
        report(`${at}[${counted[stopped].index}].${formulas.key}`, 'limit-exceeded', message);
      }
    }
  }

  // ------------------------------------------------------------ addresses read from the rows
  const editableFields = new Set(
    columns
      .filter((column) => own(column.value, 'editable') === true)
      .map((column) => column.field),
  );
  for (const rule of rules.addresses ?? []) {
    for (const column of columns) {
      const cell = own(column.value, rule.property);
      if (own(cell, 'kind') !== rule.kind) continue;
      const where = `${at}[${column.index}]`;
      const template = rule.template === undefined ? undefined : own(cell, rule.template);
      if (typeof template === 'string' && template !== '') {
        const problem = linkTemplateProblem(template);
        if (problem) report(`${where}.${rule.property}.${rule.template}`, 'unsafe-url', problem);
        // Every value is percent-encoded into its place, so the rows cannot change the scheme.
        continue;
      }
      const named = own(cell, rule.field);
      const field = typeof named === 'string' && named !== '' ? named : column.field;
      if (rule.accepts === 'inline-image') {
        // An address the document did not write out could be anything once the page runs.
        if (named === undefined && typeof own(column.value, 'formula') === 'string') {
          report(
            `${where}.formula`,
            'unsafe-url',
            'An image column cannot be calculated: a formula could build the address of a remote image.',
          );
          continue;
        }
        const open = (rules.outsideRows ?? []).find((name) => own(props, name) === true);
        if (open !== undefined) {
          report(
            `${where}.${rule.property}`,
            'unsafe-url',
            `An image column cannot be shown in a grid that takes dropped rows ("${open}"): a dropped row is not written by the document and could hold the address of a remote image.`,
          );
          continue;
        }
        if (editableFields.has(field)) {
          report(
            `${where}.${rule.property}`,
            'unsafe-url',
            `The field ${JSON.stringify(field.slice(0, 80))} holds the address of an image and cannot belong to an editable column.`,
          );
          continue;
        }
      }
      const accepts = rule.accepts === 'inline-image' ? isInlineImage : isLinkAddress;
      const message =
        rule.accepts === 'inline-image'
          ? 'An image in a document is a data:image URL (PNG, JPEG, GIF, WebP or AVIF, base64): an address the page would have to fetch is not allowed.'
          : 'A link resolves to an http, https or mailto address.';
      let reported = 0;
      eachValue(props, rules, path, field, (value, place) => {
        if (typeof value !== 'string' || accepts(value)) return true;
        report(place, 'unsafe-url', message);
        reported += 1;
        return reported < 3;
      });
    }
  }
}
