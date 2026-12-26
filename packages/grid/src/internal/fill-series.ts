/**
 * Fill slice: what the cells after (or before) a filled source hold. Pure: no DOM, no grid.
 *
 * A source of one cell is copied. A source of two or more numbers or dates that advance by one
 * constant step continues as a linear series (dates by whole days, or by whole months when the
 * day of the month is kept). Anything else repeats as a pattern. `toggle` (Ctrl or Alt held while
 * filling) swaps the two readings: one number or date becomes a series with step 1 (one day), and
 * a source that would be a series is repeated instead.
 */
import type { AeGridColumnType } from '../types.js';
import { toEpoch } from './format.js';

const DAY = 86_400_000;
/** Decimals a series value is rounded to at most, so 0.1, 0.2 continues with 0.3. */
const MAX_DECIMALS = 12;

export type FillMode = 'copy' | 'series' | 'pattern';

export interface FillSeries {
  readonly mode: FillMode;
  /** Value of the k-th filled cell, counted from 1 away from the source. */
  at(k: number): unknown;
}

function decimals(value: number): number {
  if (Number.isInteger(value)) return 0;
  const text = String(value);
  const exponent = text.indexOf('e-');
  if (exponent >= 0) return Math.min(MAX_DECIMALS, Number(text.slice(exponent + 2)) + 2);
  const dot = text.indexOf('.');
  return dot < 0 ? 0 : Math.min(MAX_DECIMALS, text.length - dot - 1);
}

function isoDay(epoch: number): string {
  return new Date(epoch).toISOString().slice(0, 10);
}

/** A date in the form the source cells have: a `Date`, epoch milliseconds or an ISO string. */
function dateLike(epoch: number, sample: unknown): unknown {
  if (Math.abs(epoch) > 8.64e15) return null;
  if (sample instanceof Date) return new Date(epoch);
  if (typeof sample === 'number') return epoch;
  if (typeof sample === 'string' && sample.length > 10) return new Date(epoch).toISOString();
  return isoDay(epoch);
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

/** `months` after an instant, on `day` of the month or the month's last day when it is shorter. */
function addMonths(epoch: number, months: number, day: number): number {
  const date = new Date(epoch);
  const total = date.getUTCFullYear() * 12 + date.getUTCMonth() + months;
  const year = Math.floor(total / 12);
  const month = total - year * 12;
  const out = new Date(epoch);
  out.setUTCFullYear(year, month, Math.min(day, daysInMonth(year, month)));
  return out.getTime();
}

/** The whole months between consecutive dates when every one keeps the day of the month, else 0. */
function monthStep(epochs: readonly number[]): { months: number; day: number } | null {
  let day = 1;
  for (const epoch of epochs) day = Math.max(day, new Date(epoch).getUTCDate());
  let months = 0;
  for (let i = 0; i < epochs.length; i++) {
    const date = new Date(epochs[i]);
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth();
    if (date.getUTCDate() !== Math.min(day, daysInMonth(year, month))) return null;
    if (epochs[i] % DAY !== epochs[0] % DAY) return null;
    if (i === 0) continue;
    const before = new Date(epochs[i - 1]);
    const step = (year - before.getUTCFullYear()) * 12 + month - before.getUTCMonth();
    if (step === 0 || (i > 1 && step !== months)) return null;
    months = step;
  }
  return months === 0 ? null : { months, day };
}

function repeat(values: readonly unknown[], backward: boolean): FillSeries {
  const n = values.length;
  return {
    mode: n === 1 ? 'copy' : 'pattern',
    at: (k) => values[backward ? n - 1 - ((k - 1) % n) : (k - 1) % n],
  };
}

/**
 * The series a run of source values continues with. `values` are in reading order (top to bottom,
 * or along the column order); `backward` fills before the first value instead of after the last.
 */
export function fillSeries(
  values: readonly unknown[],
  type: AeGridColumnType,
  toggle: boolean,
  backward: boolean,
): FillSeries {
  const n = values.length;
  if (n === 0) return { mode: 'copy', at: () => null };
  const edge = backward ? values[0] : values[n - 1];
  const sign = backward ? -1 : 1;

  if (type === 'number' && values.every((v) => typeof v === 'number' && Number.isFinite(v))) {
    const numbers = values as readonly number[];
    let step = n === 1 ? 1 : numbers[1] - numbers[0];
    let places = Math.max(decimals(numbers[0]), n === 1 ? 0 : decimals(numbers[1]));
    // Equal numbers have no step: they repeat.
    let linear = n === 1 || step !== 0;
    for (let i = 2; i < n && linear; i++) {
      places = Math.max(places, decimals(numbers[i]));
      const diff = numbers[i] - numbers[i - 1];
      linear = Math.abs(diff - step) <= 1e-9 * Math.max(1, Math.abs(step), Math.abs(diff));
    }
    // One number is copied and two or more in step continue; the modifier swaps that.
    const series = n === 1 ? toggle : linear && !toggle;
    if (series) {
      if (n > 1) step = (numbers[n - 1] - numbers[0]) / (n - 1);
      places = Math.max(places, decimals(Number(step.toFixed(MAX_DECIMALS))));
      return {
        mode: 'series',
        at: (k) => Number(((edge as number) + sign * step * k).toFixed(places)),
      };
    }
    return repeat(values, backward);
  }

  if (type === 'date') {
    const epochs = values.map(toEpoch);
    if (epochs.every((epoch) => epoch === epoch && Math.abs(epoch) <= 8.64e15)) {
      const months = n > 1 ? monthStep(epochs) : null;
      let step = n === 1 ? DAY : epochs[1] - epochs[0];
      let linear = step !== 0 && step % DAY === 0;
      for (let i = 2; i < n && linear; i++) linear = epochs[i] - epochs[i - 1] === step;
      const series = n === 1 ? toggle : (months !== null || linear) && !toggle;
      if (series) {
        const from = backward ? epochs[0] : epochs[n - 1];
        if (months) {
          return {
            mode: 'series',
            at: (k) => dateLike(addMonths(from, sign * months.months * k, months.day), edge),
          };
        }
        if (n === 1) step = DAY;
        return { mode: 'series', at: (k) => dateLike(from + sign * step * k, edge) };
      }
    }
  }
  return repeat(values, backward);
}
