/**
 * Rules between the charts of a component and its columns (`columnRules.charts`), which no
 * schema of one chart can say: how many values the charts draw in all, and that a chart names
 * columns it can draw. They run once every property is well-formed on its own.
 *
 * The values here are the validator's frozen copies: plain JSON, read as own properties.
 */
import { segment } from './limits.js';
import type { AgentUiColumnRules, AgentUiValidationIssue } from './types.js';

type Report = (path: string, code: AgentUiValidationIssue['code'], message: string) => void;
type Json = Record<string, unknown>;
type ChartRules = NonNullable<AgentUiColumnRules['charts']>;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const own = (value: unknown, key: string): unknown =>
  isObject(value) && Object.hasOwn(value, key) ? value[key] : undefined;
const shown = (id: string): string => JSON.stringify(id.slice(0, 80));
const count = (value: number): string => value.toLocaleString('en-US');

/** Whether a column holds numbers, as the component reads it: a formula does unless typed. */
function holdsNumbers(column: Json): boolean {
  const type = own(column, 'type');
  return type === 'number' || (type === undefined && typeof own(column, 'formula') === 'string');
}

/**
 * Checks the charts of a component. `columns` maps the ids of the document's columns to the
 * columns, or is undefined when the document leaves the columns to the application.
 */
export function checkChartRules(
  props: Json,
  rules: ChartRules,
  columns: ReadonlyMap<string, Json> | undefined,
  path: string,
  report: Report,
): void {
  const generated = (id: string): boolean => id.startsWith(rules.generatedPrefix);
  for (const keys of rules.lists) {
    let list: unknown = props;
    let at = path;
    for (const key of keys) {
      list = own(list, key);
      at = segment(at, key);
    }
    if (!Array.isArray(list)) continue;
    let marks = 0;
    for (let index = 0; index < list.length; index += 1) {
      const chart: unknown = list[index];
      if (!isObject(chart)) continue;
      const where = `${at}[${index}]`;
      const pivot = own(chart, 'source') === 'pivot';
      const names = (key: string): string[] => {
        const value = own(chart, key);
        return Array.isArray(value) ? value.filter((entry) => typeof entry === 'string') : [];
      };
      const series = names('series');
      for (const key of ['series', 'hiddenSeries']) {
        const seen = new Set<string>();
        const ids = names(key);
        for (let i = 0; i < ids.length; i += 1) {
          if (seen.has(ids[i])) {
            report(
              `${where}.${key}[${i}]`,
              'invalid-property',
              `A chart names a column once in "${key}"; ${shown(ids[i])} is listed again.`,
            );
            break;
          }
          seen.add(ids[i]);
        }
      }
      if (pivot) {
        for (const key of ['series', 'hiddenSeries']) {
          const other = names(key).findIndex((id) => !generated(id));
          if (other >= 0) {
            report(
              `${where}.${key}[${other}]`,
              'invalid-property',
              `A chart with source "pivot" draws generated columns of the pivot, whose ids start with "${rules.generatedPrefix}" (for the totals, "${rules.generatedPrefix}total:<column>:<aggregate>"); leave "${key}" out to chart the totals.`,
            );
          }
        }
      } else {
        const category = own(chart, 'category');
        const misplaced = ['series', 'hiddenSeries']
          .map((key) => [key, names(key).findIndex(generated)] as const)
          .find(([, position]) => position >= 0);
        if (misplaced || (typeof category === 'string' && generated(category))) {
          report(
            misplaced ? `${where}.${misplaced[0]}[${misplaced[1]}]` : `${where}.category`,
            'invalid-property',
            `A chart of the rows names columns of the data; a generated column ("${rules.generatedPrefix}...") belongs to a chart with source "pivot".`,
          );
        } else if (columns) {
          const counting = own(chart, 'aggregate') === 'count';
          const text = series.findIndex((id) => {
            const column = columns.get(id);
            return column !== undefined && !counting && !holdsNumbers(column);
          });
          if (text >= 0) {
            report(
              `${where}.series[${text}]`,
              'invalid-property',
              `The column ${shown(series[text])} does not hold numbers (type: "number"), so the chart would leave it out. Name number columns, or count the rows of any column with aggregate: "count".`,
            );
          }
          const column = typeof category === 'string' ? columns.get(category) : undefined;
          const type = own(column, 'type');
          if (own(chart, 'type') === 'scatter' && column && type !== 'number' && type !== 'date') {
            report(
              `${where}.category`,
              'invalid-property',
              'The category of a scatter chart is the x value of its points: a number or date column. Leave it out to read x from the first series.',
            );
          }
        }
      }
      const limit = own(chart, 'maxCategories');
      const categories = typeof limit === 'number' ? limit : rules.defaultCategories;
      const drawn =
        (series.length > 0 ? series.length : pivot ? rules.assumedPivotSeries : 1) * categories;
      if (drawn > rules.maxMarks) {
        report(
          where,
          'limit-exceeded',
          `A chart draws at most ${count(rules.maxMarks)} values: its series times "maxCategories" (${rules.defaultCategories} when left out). This one asks for ${count(drawn)}, and the grid would cut its categories. Name fewer series or lower "maxCategories".`,
        );
      }
      marks += Math.min(drawn, rules.maxMarks);
    }
    if (marks > rules.maxDocumentMarks) {
      report(
        at,
        'limit-exceeded',
        `The charts of a document draw at most ${count(rules.maxDocumentMarks)} values in all (for each chart, its series times "maxCategories", ${rules.defaultCategories} when left out); these ask for ${count(marks)}. Use fewer charts, fewer series or a lower "maxCategories".`,
      );
    }
  }
}
