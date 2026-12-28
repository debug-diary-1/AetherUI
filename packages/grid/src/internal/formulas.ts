/**
 * Calculated columns slice: the layer. It plans the columns that have a `formula`
 * (internal/formula.ts), hands the plan to the pipeline, which computes them before every query
 * that needs them (internal/pipeline.ts, `calc*`), shows the results through the row source, and
 * reports what could not be computed. See INTERNALS.md, "Calculated columns".
 */
import { PackedText } from './packed-text.js';
import type { AeGridFormulaIssue, AeGridFormulaIssuesEventDetail } from '../types.js';
import { announce } from './announce.js';
import { setCellDescription } from './cell-attrs.js';
import type {
  ColumnLookup,
  GridHost,
  GridLayer,
  PackedColumn,
  RenderWindow,
  RowSource,
} from './contracts.js';
import { CALC_FIELD, calcValue, ISSUE_MARKERS, planFormulas, ROW_MARKERS } from './formula.js';
import type { CalcColumn, CalcResult, FormulaIssueCode } from './formula.js';
import type { MessageKey, Msg } from './messages.js';
import type { Pipeline } from './pipeline.js';

/** What the element reaches of this layer. */
export interface FormulasLayer extends GridLayer {
  /** Once, at construction: where results are computed, and the grid's messages. */
  attach(pipeline: Pipeline, msg: Msg): void;
  /** The row source that also answers for calculated columns. */
  wrap(source: RowSource): RowSource;
  issues(columns: ColumnLookup): AeGridFormulaIssue[];
}

const ISSUE_MESSAGES: Record<FormulaIssueCode, MessageKey> = {
  syntax: 'formulaSyntax',
  'unknown-column': 'formulaUnknownColumn',
  'unknown-function': 'formulaUnknownFunction',
  arguments: 'formulaArguments',
  'too-long': 'formulaTooLong',
  'too-complex': 'formulaTooComplex',
  cycle: 'formulaCycle',
  'too-deep': 'formulaTooDeep',
  'too-many': 'formulaTooMany',
  'depends-on-error': 'formulaDependsOnError',
  'big-integer': 'formulaBigInteger',
  'too-expensive': 'formulaTooExpensive',
};

const ROW_MESSAGES: Record<string, MessageKey> = {
  [ROW_MARKERS[1]]: 'formulaDivisionByZero',
  [ROW_MARKERS[2]]: 'formulaWrongValue',
  [ROW_MARKERS[3]]: 'formulaNotANumber',
  [ROW_MARKERS[4]]: 'formulaReadsError',
};

/**
 * A row source whose calculated columns read the pipeline's results. A cell whose column is
 * not complete yet is computed for its row alone (`Pipeline.calcCell`).
 */
function calculatedSource(inner: RowSource, pipeline: Pipeline): RowSource {
  const results: ReadonlyMap<string, CalcResult> = pipeline.calcResults;
  const source: RowSource = {
    get rowCount() {
      return inner.rowCount;
    },
    idField: inner.idField,
    value(sourceIndex, col) {
      if (col.formula === undefined) return inner.value(sourceIndex, col);
      const result = results.get(col.id);
      return result ? calcValue(result, sourceIndex) : pipeline.calcCell(col, sourceIndex);
    },
    packed(col) {
      if (col.formula === undefined) return undefined;
      const result = results.get(col.id);
      return result && result.marker === null && result.data instanceof PackedText
        ? (result as PackedColumn)
        : undefined;
    },
    rowId: (sourceIndex) => inner.rowId(sourceIndex),
    indexOfId: (id) => inner.indexOfId(id),
    isLoaded: (sourceIndex) => inner.isLoaded(sourceIndex),
    row: (sourceIndex) => inner.row(sourceIndex),
    column(field) {
      if (!field.startsWith(CALC_FIELD)) return inner.column?.(field);
      // A computed number column is a typed array of its values: the pipeline uses it as it is.
      const result = results.get(field.slice(CALC_FIELD.length));
      return result && result.type === 'number' && result.data instanceof Float64Array
        ? result.data
        : undefined;
    },
  };
  // A calculated cell has no place in the data to write to.
  if (inner.set) {
    source.set = (sourceIndex, col, value) =>
      col.formula === undefined &&
      (inner.set as NonNullable<RowSource['set']>)(sourceIndex, col, value);
  }
  if (inner.move)
    source.move = (from, to) => (inner.move as NonNullable<RowSource['move']>)(from, to);
  return source;
}

export function formulasLayer(): FormulasLayer {
  let host: GridHost | null = null;
  let pipeline: Pipeline | null = null;
  let msg: Msg | null = null;
  let plan: CalcColumn[] = [];
  let planKey = '';
  let plannedFor: readonly unknown[] | null = null;
  let reported = '[]';
  let unshownKey = '';

  /**
   * Tell the pipeline which calculated columns are not on display (hidden, or in a collapsed
   * column group): it leaves those for when something reads them.
   */
  const show = () => {
    if (!pipeline || !host) return;
    const unshown: string[] = [];
    const shown = host.layout.byId;
    for (const entry of plan) if (!shown.has(entry.col.id)) unshown.push(entry.col.id);
    const key = unshown.join('\u0001');
    if (key === unshownKey) return;
    unshownKey = key;
    pipeline.calcShow(new Set(unshown));
  };

  const sync = (columns: ColumnLookup) => {
    if (!pipeline || columns.all === plannedFor) return;
    plannedFor = columns.all;
    const next = columns.all.some((col) => col.formula !== undefined)
      ? planFormulas(columns.all)
      : [];
    // An equal plan keeps its identity, so a computation under way is not started again.
    const key = next.map((entry) => `${entry.col.id}\u0001${entry.signature}`).join('\u0002');
    if (key === planKey && next.length === plan.length) {
      // The columns are new objects; what they read and how is the same.
      for (let k = 0; k < next.length; k++) {
        plan[k].col = next[k].col;
        plan[k].deps = next[k].deps;
        plan[k].issue = next[k].issue;
      }
      return;
    }
    planKey = key;
    plan = next;
    pipeline.setCalc(plan);
  };

  const issueOf = (
    columnId: string,
    code: FormulaIssueCode,
    name: string | undefined,
    position: number | undefined,
  ): AeGridFormulaIssue => {
    const text = (msg as Msg)(ISSUE_MESSAGES[code], { name: name ?? '' });
    return position === undefined
      ? { columnId, code, message: text }
      : { columnId, code, message: text, position: position + 1 };
  };

  const issues = (columns: ColumnLookup): AeGridFormulaIssue[] => {
    if (!pipeline || !msg) return [];
    sync(columns);
    const out: AeGridFormulaIssue[] = [];
    const runtime = pipeline.calcRuntimeIssues();
    for (const entry of plan) {
      const id = entry.col.id;
      if (entry.issue)
        out.push(issueOf(id, entry.issue.code, entry.issue.name, entry.issue.position));
      else if (runtime.has(id)) {
        out.push(issueOf(id, runtime.get(id) as FormulaIssueCode, undefined, undefined));
      }
    }
    return out;
  };

  /** Say why a cell shows a marker, to assistive technology too; undo it when the cell is reused. */
  const describe = (window: RenderWindow, list: readonly AeGridFormulaIssue[]) => {
    const grid = host as GridHost;
    const text = msg as Msg;
    const columnIssue = new Map<string, string>();
    for (const issue of list) columnIssue.set(issue.columnId, issue.message);
    for (const entry of plan) {
      const id = entry.col.id;
      if (!grid.layout.byId.has(id)) continue;
      const whole = columnIssue.get(id);
      for (let row = window.firstRow; row <= window.lastRow; row++) {
        const cell = grid.cellElement(row, id);
        if (!cell) continue;
        let description: string | undefined;
        if (grid.view.sourceAt(row) >= 0) {
          const shown = cell.textContent ?? '';
          if (whole !== undefined && shown === ISSUE_MARKERS[entry.issue?.code ?? 'big-integer']) {
            description = whole;
          } else if (whole !== undefined && shown.startsWith('#')) description = whole;
          else if (shown.startsWith('#') && ROW_MESSAGES[shown]) {
            // By the row's own code: text that reads like a marker is a value. (A cell painted
            // earlier whose row is not held any more is described by what it shows.)
            const code = (pipeline as Pipeline).calcCode(entry.col, grid.view.sourceAt(row));
            if (code < 0 || ROW_MARKERS[code] === shown) description = text(ROW_MESSAGES[shown]);
          }
        }
        // The description is this layer's piece of the attribute; a note keeps its own.
        if (description !== undefined) {
          setCellDescription(cell, 'formula', description);
          cell.setAttribute('data-formula-error', '');
        } else if (cell.hasAttribute('data-formula-error')) {
          cell.removeAttribute('data-formula-error');
          setCellDescription(cell, 'formula', null);
        }
      }
    }
  };

  return {
    name: 'formulas',

    attach(nextPipeline, nextMsg) {
      pipeline = nextPipeline;
      msg = nextMsg;
    },

    wrap(source) {
      return pipeline ? calculatedSource(source, pipeline) : source;
    },

    issues,

    connect(next) {
      host = next;
    },

    // Called right before the pipeline runs: the plan follows the columns.
    extendQuery(_query, columns) {
      sync(columns);
      show();
    },

    afterPaint(window) {
      if (!host || !pipeline || !msg) return;
      if (plan.length === 0 && reported === '[]') return;
      // A column that came on display is computed from now on.
      show();
      const columns: ColumnLookup = {
        get: (id) => (host as GridHost).column(id),
        all: plannedFor as ColumnLookup['all'],
      };
      const list = issues(columns);
      const json = JSON.stringify(list);
      // What is found while computing is known when the columns are complete: one report then.
      if (json !== reported && !pipeline.calcPending) {
        reported = json;
        host.emit('ae-grid-formula-issues', {
          issues: list,
        } satisfies AeGridFormulaIssuesEventDetail);
        if (list.length > 0) announce(msg('formulaIssuesFound', { count: list.length }));
      }
      if (plan.length > 0) describe(window, list);
    },
  };
}
