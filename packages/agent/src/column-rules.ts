/**
 * Rules between the columns of a component and its rows, which no schema of one property can
 * say: a calculated column names other columns, and a column that draws its values as links or
 * images reads addresses out of the rows. A component declares them in its contract
 * (`columnRules`); they run once every property is well-formed on its own, so a formula here
 * has already been read once (`x-formula`).
 *
 * The values here are the validator's frozen copies: plain JSON, read as own properties.
 */
import { checkFormula, formulaWork } from './formula-check.js';
import type { FormulaShape } from './formula-check.js';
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

/** Checks the rules a component declares between its columns and its rows. */
export function checkColumnRules(
  props: Json,
  rules: AgentUiColumnRules,
  path: string,
  report: Report,
): void {
  const list = own(props, rules.columns);
  if (!Array.isArray(list)) return;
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
    // What the formulas cost over all rows: the grid computes every row before it draws one.
    if (!failed && shapes.size > 0 && shapes.size === calculated) {
      let rowCount = 0;
      for (const name of rules.rows) {
        const rows = own(props, name);
        if (Array.isArray(rows)) rowCount += rows.length;
        else {
          const lists = Object.values(
            isObject(own(rows, 'columns')) ? (own(rows, 'columns') as Json) : {},
          );
          const stated = own(rows, 'rowCount');
          rowCount += Math.max(
            typeof stated === 'number' ? stated : 0,
            ...lists.map((values) => (Array.isArray(values) ? values.length : 0)),
          );
        }
      }
      // A document without rows gets them from the application: the budget then covers as many
      // rows as a document could carry, of text of an everyday length.
      const assumed = rowCount === 0;
      if (assumed) rowCount = formulas.assumedRows;
      const SHORT = 8;
      const assumedLength = (column: Column | undefined): number => {
        const type = own(column?.value, 'type');
        if (type === 'number' || type === 'boolean') return SHORT;
        return type === 'date' ? 32 : formulas.assumedTextLength;
      };
      const fieldLengths = new Map<string, number>();
      const lengths = new Map<string, number>();
      const steps = new Map<string, number>();
      const lengthOf = (id: string): number => {
        const known = lengths.get(id);
        if (known !== undefined) return known;
        const shape = shapes.get(id);
        let length = 0;
        if (shape) {
          const work = formulaWork(shape, lengthOf);
          steps.set(id, work.steps + work.length);
          length = work.length;
        } else {
          const field = byId.get(id)?.field ?? id;
          length = assumed ? assumedLength(byId.get(id)) : (fieldLengths.get(field) ?? -1);
          if (length < 0) {
            length = SHORT;
            eachValue(props, rules, path, field, (value) => {
              if (typeof value === 'string' && value.length > length) length = value.length;
              return true;
            });
            fieldLengths.set(field, length);
          }
        }
        lengths.set(id, length);
        return length;
      };
      let total = 0;
      let heaviest: Column | undefined;
      for (const column of columns) {
        if (!shapes.has(column.id)) continue;
        lengthOf(column.id);
        const own = steps.get(column.id) ?? 0;
        total += own;
        if (!heaviest || own > (steps.get(heaviest.id) ?? 0)) heaviest = column;
      }
      if (heaviest && total * rowCount > formulas.maxWork) {
        report(
          `${at}[${heaviest.index}].${formulas.key}`,
          'limit-exceeded',
          `The calculated columns of a document take at most ${formulas.maxWork.toLocaleString('en-US')} steps over all its rows (each value, operator and call of a formula, plus the length of the text it reads, for every row); these take about ${(total * rowCount).toLocaleString('en-US')}${assumed ? ` for ${formulas.assumedRows.toLocaleString('en-US')} rows the application may assign` : ''}. Use fewer rows, shorter text or simpler formulas.`,
        );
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
