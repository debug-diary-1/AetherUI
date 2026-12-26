/**
 * Column definitions made from the data, for a grid that was given rows but no columns. Reads a
 * bounded sample only, whatever the size of the data. No DOM.
 */
import type { AeGridColumn, AeGridColumnType } from '../types.js';
import { SELECT_COLUMN_ID } from './columns.js';

/** Most columns that are generated; further fields are left out (and reported). */
export const AUTO_COLUMN_LIMIT = 500;
/** Rows (or values of a columnar field) looked at for field names and types. */
export const AUTO_COLUMN_SAMPLE = 100;
/** Longest field name that becomes a column (the longest column id). */
const MAX_NAME = 200;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})?)?$/;

const SAW_NUMBER = 1;
const SAW_BOOLEAN = 2;
const SAW_DATE = 4;
const SAW_TEXT = 8;
const SAW_NESTED = 16;

function kindOf(value: unknown): number {
  switch (typeof value) {
    case 'number':
    case 'bigint':
      return SAW_NUMBER;
    case 'boolean':
      return SAW_BOOLEAN;
    case 'string':
      // Empty text says nothing about the type.
      return value === '' ? 0 : ISO_DATE.test(value) ? SAW_DATE : SAW_TEXT;
    case 'object':
      return value === null ? 0 : value instanceof Date ? SAW_DATE : SAW_NESTED;
    case 'undefined':
      return 0;
    default:
      // Functions and symbols are not cell values.
      return SAW_NESTED;
  }
}

function typeOf(seen: number): AeGridColumnType {
  if (seen === SAW_NUMBER) return 'number';
  if (seen === SAW_BOOLEAN) return 'boolean';
  if (seen === SAW_DATE) return 'date';
  return 'text';
}

/**
 * Whether a field name can be a generated column: the column model reads a dotted field as a
 * path, cuts long ids, and never touches the keys of the prototype chain.
 */
function usable(name: string): boolean {
  return (
    name !== '' &&
    name.length <= MAX_NAME &&
    name !== '__proto__' &&
    name !== 'constructor' &&
    name !== 'prototype' &&
    name !== SELECT_COLUMN_ID &&
    !name.includes('.')
  );
}

export interface AutoColumns {
  defs: AeGridColumn[];
  /** Field names and types, to tell whether new data has the same shape. */
  key: string;
  /** Whether fields were left out because of `AUTO_COLUMN_LIMIT`. */
  more: boolean;
}

const hasOwn = Object.prototype.hasOwnProperty;

function build(names: string[], seen: number[], more: boolean): AutoColumns | null {
  const defs: AeGridColumn[] = [];
  for (let i = 0; i < names.length; i++) {
    // A field that only ever held objects or arrays has nothing a cell can show.
    if (seen[i] === SAW_NESTED) continue;
    defs.push({ id: names[i], field: names[i], header: names[i], type: typeOf(seen[i]) });
  }
  if (defs.length === 0) return null;
  return { defs, key: JSON.stringify(defs.map((def) => [def.id, def.type])), more };
}

/**
 * Columns for row objects or columnar data: one per field name, in the order the names first
 * appear, typed from the sampled values. `null` when the data names no usable field (no rows, rows
 * that are not objects).
 */
export function inferColumns(data: unknown): AutoColumns | null {
  const names: string[] = [];
  const seen: number[] = [];
  let more = false;
  if (Array.isArray(data)) {
    const index = new Map<string, number>();
    const count = Math.min(data.length, AUTO_COLUMN_SAMPLE);
    for (let r = 0; r < count; r++) {
      const row: unknown = data[r];
      if (row === null || typeof row !== 'object' || Array.isArray(row)) continue;
      const record = row as Record<string, unknown>;
      // Once the limit is reached the fields are settled: later rows only refine their types,
      // so a row with very many keys is enumerated once.
      if (!more) {
        for (const name in record) {
          if (!hasOwn.call(record, name) || index.has(name) || !usable(name)) continue;
          if (names.length >= AUTO_COLUMN_LIMIT) {
            more = true;
            break;
          }
          index.set(name, names.length);
          names.push(name);
          seen.push(0);
        }
      }
      for (let i = 0; i < names.length; i++) {
        const name = names[i];
        if (hasOwn.call(record, name)) seen[i] |= kindOf(record[name]);
      }
    }
    return build(names, seen, more);
  }
  if (data === null || typeof data !== 'object') return null;
  const columns = (data as { columns?: unknown }).columns;
  if (columns === null || typeof columns !== 'object' || Array.isArray(columns)) return null;
  const fields = columns as Record<string, unknown>;
  for (const name in fields) {
    if (!hasOwn.call(fields, name) || !usable(name)) continue;
    const values = fields[name];
    let kinds = 0;
    if (ArrayBuffer.isView(values) && !(values instanceof DataView)) {
      kinds = SAW_NUMBER;
    } else if (Array.isArray(values)) {
      const count = Math.min(values.length, AUTO_COLUMN_SAMPLE);
      for (let i = 0; i < count; i++) kinds |= kindOf(values[i]);
    } else {
      continue;
    }
    if (names.length >= AUTO_COLUMN_LIMIT) {
      more = true;
      break;
    }
    names.push(name);
    seen.push(kinds);
  }
  return build(names, seen, more);
}
