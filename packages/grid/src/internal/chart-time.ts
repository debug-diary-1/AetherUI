/**
 * Charts slice: the scale of a time axis. Ticks stand on boundaries of the calendar (a second,
 * a minute, an hour, a day, a Monday, the first of a month, of a quarter, of a year) in the time
 * zone the dates are shown in, and are named by `Intl` in the grid's locale. Nothing here touches
 * the DOM; a chart and a sparkline place their points with `position`.
 */

export type TimeUnit = 'second' | 'minute' | 'hour' | 'day' | 'week' | 'month' | 'year';

export interface TimeTicks {
  /** Epoch milliseconds of each tick, ascending, all inside the domain. */
  ticks: number[];
  unit: TimeUnit;
  /** How many units lie between two ticks. */
  step: number;
  /** The ends of the axis: the data, with nothing added. */
  low: number;
  high: number;
}

/** Most ticks a time axis holds, whatever is asked for. */
export const MAX_TIME_TICKS = 24;

/** The largest distance from 1970 that is a date (ECMAScript): what lies beyond is not placed. */
export const MAX_EPOCH = 8.64e15;

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The steps an axis may take, smallest first: [unit, count, about how many milliseconds]. */
const STEPS: ReadonlyArray<readonly [TimeUnit, number, number]> = [
  ['second', 1, SECOND],
  ['second', 5, 5 * SECOND],
  ['second', 15, 15 * SECOND],
  ['second', 30, 30 * SECOND],
  ['minute', 1, MINUTE],
  ['minute', 5, 5 * MINUTE],
  ['minute', 15, 15 * MINUTE],
  ['minute', 30, 30 * MINUTE],
  ['hour', 1, HOUR],
  ['hour', 3, 3 * HOUR],
  ['hour', 6, 6 * HOUR],
  ['hour', 12, 12 * HOUR],
  ['day', 1, DAY],
  ['day', 2, 2 * DAY],
  ['week', 1, 7 * DAY],
  ['week', 2, 14 * DAY],
  ['month', 1, 30.44 * DAY],
  ['month', 3, 91.31 * DAY],
  ['month', 6, 182.62 * DAY],
  ['year', 1, 365.25 * DAY],
  ['year', 2, 730.5 * DAY],
  ['year', 5, 1826.25 * DAY],
  ['year', 10, 3652.5 * DAY],
  ['year', 20, 7305 * DAY],
  ['year', 50, 18262.5 * DAY],
  ['year', 100, 36525 * DAY],
  ['year', 200, 73050 * DAY],
  ['year', 500, 182625 * DAY],
  ['year', 1000, 365250 * DAY],
  ['year', 5000, 1826250 * DAY],
  ['year', 20000, 7305000 * DAY],
  ['year', 100000, 36525000 * DAY],
];

/** A time a chart can place: a date, in the sense of ECMAScript. */
export const placeable = (time: number): boolean => time === time && Math.abs(time) <= MAX_EPOCH;

/**
 * The clock of a time zone. `wall(t)` is the moment `t` as that zone's clock shows it, written
 * as if the clock were UTC, so that the calendar can be worked out with the UTC methods of
 * `Date`; `instant(w)` is the way back. An unknown zone, or none, is the zone of the runtime.
 */
export interface Clock {
  readonly zone: string | undefined;
  wall(time: number): number;
  instant(wall: number): number;
}

const clocks = new Map<string, Clock>();

export function clockOf(zone: string | undefined): Clock {
  const key = zone ?? '';
  const known = clocks.get(key);
  if (known) return known;
  let parts: Intl.DateTimeFormat | null = null;
  let resolved = zone;
  try {
    parts = new Intl.DateTimeFormat('en-US-u-ca-gregory-nu-latn', {
      timeZone: zone,
      hourCycle: 'h23',
      era: 'short',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
  } catch {
    // A zone `Intl` does not know: the runtime's.
    resolved = undefined;
    parts = null;
  }
  let clock: Clock;
  if (parts && /^(utc|gmt|etc\/utc|etc\/gmt|z)$/i.test(parts.resolvedOptions().timeZone)) {
    clock = { zone: resolved, wall: (time) => time, instant: (wall) => wall };
  } else if (parts) {
    const format = parts;
    const wall = (time: number): number => {
      if (!placeable(time)) return time;
      let year = 1970;
      let month = 1;
      let day = 1;
      let hour = 0;
      let minute = 0;
      let second = 0;
      let before = false;
      for (const part of format.formatToParts(time)) {
        const n = Number(part.value);
        if (part.type === 'year') year = n;
        else if (part.type === 'month') month = n;
        else if (part.type === 'day') day = n;
        else if (part.type === 'hour') hour = n % 24;
        else if (part.type === 'minute') minute = n;
        else if (part.type === 'second') second = n;
        else if (part.type === 'era') before = /^b/i.test(part.value);
      }
      const at = new Date(0);
      at.setUTCFullYear(before ? 1 - year : year, month - 1, day);
      at.setUTCHours(hour, minute, second, ((time % 1000) + 1000) % 1000);
      return at.getTime();
    };
    clock = {
      zone: resolved,
      wall,
      instant(w) {
        if (!placeable(w)) return w;
        // The offset at the guess, then at what the guess gives: right on both sides of a
        // change of the clock, except inside the hour that the clock skips.
        let time = w - (wall(w) - w);
        time = w - (wall(time) - time);
        return time;
      },
    };
  } else {
    clock = {
      zone: undefined,
      wall: (time) => (placeable(time) ? time - new Date(time).getTimezoneOffset() * MINUTE : time),
      instant(w) {
        if (!placeable(w)) return w;
        let time = w + new Date(w).getTimezoneOffset() * MINUTE;
        time = w + new Date(time).getTimezoneOffset() * MINUTE;
        return time;
      },
    };
  }
  if (clocks.size < 64) clocks.set(key, clock);
  return clock;
}

/** The first boundary of `step` units at or before the wall time `w`. */
function floorTo(w: number, unit: TimeUnit, step: number): number {
  if (unit === 'second') return Math.floor(w / (step * SECOND)) * step * SECOND;
  if (unit === 'minute') return Math.floor(w / (step * MINUTE)) * step * MINUTE;
  if (unit === 'hour') return Math.floor(w / (step * HOUR)) * step * HOUR;
  if (unit === 'day') return Math.floor(w / (step * DAY)) * step * DAY;
  // 5 January 1970 was a Monday: weeks begin there.
  if (unit === 'week')
    return Math.floor((w - 4 * DAY) / (step * 7 * DAY)) * step * 7 * DAY + 4 * DAY;
  const at = new Date(w);
  const year = at.getUTCFullYear();
  if (unit === 'month') {
    const months = Math.floor((year * 12 + at.getUTCMonth()) / step) * step;
    const out = new Date(0);
    out.setUTCFullYear(Math.floor(months / 12), ((months % 12) + 12) % 12, 1);
    return out.getTime();
  }
  const out = new Date(0);
  out.setUTCFullYear(Math.floor(year / step) * step, 0, 1);
  // Before the first date there is: the boundary after it.
  if (!placeable(out.getTime()))
    (out.setTime(0), out.setUTCFullYear(Math.ceil(year / step) * step, 0, 1));
  return out.getTime();
}

/** The boundary after the boundary `w`. */
function advance(w: number, unit: TimeUnit, step: number): number {
  if (unit === 'second') return w + step * SECOND;
  if (unit === 'minute') return w + step * MINUTE;
  if (unit === 'hour') return w + step * HOUR;
  if (unit === 'day') return w + step * DAY;
  if (unit === 'week') return w + step * 7 * DAY;
  const at = new Date(w);
  const out = new Date(0);
  if (unit === 'month') {
    const months = at.getUTCFullYear() * 12 + at.getUTCMonth() + step;
    out.setUTCFullYear(Math.floor(months / 12), ((months % 12) + 12) % 12, 1);
  } else out.setUTCFullYear(at.getUTCFullYear() + step, 0, 1);
  return out.getTime();
}

/**
 * Ticks for the times `low` to `high`, about `target` of them (2 to `MAX_TIME_TICKS`). The axis
 * runs from `low` to `high` exactly: a time axis does not start before its data, and a tick
 * outside the data is left out. Times that are not dates give no ticks.
 */
export function timeTicks(low: number, high: number, target: number, clock: Clock): TimeTicks {
  const out: TimeTicks = { ticks: [], unit: 'day', step: 1, low, high };
  if (!placeable(low) || !placeable(high) || high < low) return out;
  const want = Math.max(2, Math.min(MAX_TIME_TICKS, Math.floor(target) || 2));
  const span = high - low;
  let chosen = STEPS[STEPS.length - 1];
  for (const entry of STEPS) {
    if (span / entry[2] <= want) {
      chosen = entry;
      break;
    }
  }
  out.unit = chosen[0];
  out.step = chosen[1];
  const lowWall = clock.wall(low);
  const highWall = clock.wall(high);
  let w = floorTo(lowWall, out.unit, out.step);
  // Never more than the cap, whatever the calendar does at the ends of what a date can be.
  for (let k = 0; k < MAX_TIME_TICKS + 2 && w <= highWall; k++) {
    if (w >= lowWall && placeable(w)) {
      const time = clock.instant(w);
      if (time >= low && time <= high && out.ticks.length < MAX_TIME_TICKS) out.ticks.push(time);
    }
    const next = advance(w, out.unit, out.step);
    if (!(next > w)) break;
    w = next;
  }
  // One moment, or a span between two boundaries: the axis still says when.
  if (out.ticks.length === 0) out.ticks.push(low);
  return out;
}

/**
 * The text of a tick: as much of the date as the step of the axis tells apart, in the locale's
 * own order and words. `span` is the length of the axis: days of more than a year name the
 * year, hours of more than a day name the day.
 */
export function timeLabeller(
  locale: string | undefined,
  clock: Clock,
  unit: TimeUnit,
  span: number,
): (time: number) => string {
  let options: Intl.DateTimeFormatOptions;
  if (unit === 'year') options = { year: 'numeric' };
  else if (unit === 'month') options = { year: 'numeric', month: 'short' };
  else if (unit === 'week' || unit === 'day') {
    options =
      span > 300 * DAY
        ? { year: 'numeric', month: 'short', day: 'numeric' }
        : { month: 'short', day: 'numeric' };
  } else if (unit === 'second') {
    options = { hour: 'numeric', minute: '2-digit', second: '2-digit' };
  } else {
    options =
      span > 20 * HOUR
        ? { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }
        : { hour: 'numeric', minute: '2-digit' };
  }
  let format: Intl.DateTimeFormat;
  try {
    format = new Intl.DateTimeFormat(locale, { ...options, timeZone: clock.zone });
  } catch {
    format = new Intl.DateTimeFormat(undefined, options);
  }
  return (time) => (placeable(time) ? format.format(time) : '');
}

/** Where a time lies on an axis from `low` to `high`: 0 to 1, the middle when it is one moment. */
export const timeShare = (time: number, low: number, high: number): number =>
  high > low ? (time - low) / (high - low) : 0.5;
