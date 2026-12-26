/**
 * Rules between the charts of a component and its columns (`columnRules.charts`), which no
 * schema of one chart can say: how many values a chart draws, and that it names columns it
 * can draw. They run once every property is well-formed on its own.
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
      const kind = own(chart, 'type');
      if (kind === 'pie' || kind === 'donut') {
        // A circle holds the shares of one series: the grid draws the first that is not hidden.
        const hidden = new Set(names('hiddenSeries'));
        const drawn = series.filter((id) => !hidden.has(id));
        if (drawn.length > 1) {
          report(
            `${where}.series[${series.indexOf(drawn[1])}]`,
            'invalid-property',
            `A ${kind} chart draws one series, the first of "series" that "hiddenSeries" does not list: ${shown(drawn[0])} would be drawn and ${count(drawn.length - 1)} more left out. Name one series, or use another type.`,
          );
        }
      }
      if (pivot && series.length === 0 && (kind === 'pie' || kind === 'donut')) {
        // Left to the component, the series are the pivot's: one for each value, and with
        // pivot columns one for each of their groups as well.
        const onDisplay = own(props, 'pivot') ?? own(own(props, 'view'), 'pivot');
        const several = (key: string, most: number): boolean => {
          const list = own(onDisplay, key);
          return Array.isArray(list) && list.length > most;
        };
        if (several('values', 1) || several('columns', 0)) {
          report(
            `${where}.type`,
            'invalid-property',
            `A ${kind} chart draws one series, and this pivot has several (one for each value, and for each group of its columns): the first would be drawn and the others left out. Name the one to draw in "series", or use another type.`,
          );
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
        const dated = typeof category === 'string' ? own(columns?.get(category), 'type') : '';
        if (
          own(chart, 'axis') === 'time' &&
          (typeof category !== 'string' || (columns?.has(category) && dated !== 'date'))
        ) {
          report(
            `${where}.axis`,
            'invalid-property',
            'A time axis places the categories of a date column in time: "category" must name a column with type: "date". Without one the grid shows the categories side by side.',
          );
        }
        if (own(chart, 'filterByCategory') === true && typeof category !== 'string') {
          report(
            `${where}.filterByCategory`,
            'invalid-property',
            'A chart filters the grid by the values of its "category" column: name one, or leave "filterByCategory" out.',
          );
        }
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
    }
  }
}
