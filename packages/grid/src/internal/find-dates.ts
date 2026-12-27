/**
 * The text of a formatted date, put together from parts that were formatted before.
 *
 * `Intl.DateTimeFormat` writes a moment from the fields of its local time: the parts of the
 * date (era, year, month, day, day of the week) from the calendar day, the parts of the time
 * (hour, minute, second, part of the day) from the time of day, in an order and between signs
 * that the format fixes when it is made. So the text of a moment is the texts of its local day
 * and of its local time of day, interleaved, and a column of a million moments has a few
 * thousand days and at most 86,400 times of day to format. See INTERNALS.md, "Find over dates".
 *
 * Nothing here guesses: where the local day and time of a moment cannot be had exactly, or the
 * format writes anything else (the name of a time zone, fractions of a second), there is no
 * writer and the caller formats the value. What is taken from elsewhere than the format itself
 * is checked against it: the local day and time of a moment against the fields `Intl` writes
 * for it (at every day that is new, at one moment in a thousand, and at both ends of every
 * span of a named zone), and every text that fills the memory against what the grid shows for
 * that moment. One difference retires the writer of that format for good.
 */
import type { Col, GridHost } from './contracts.js';

const DAY_MS = 86_400_000;
/** Moments whose local day is a day `Date` can hold, with room for any offset. */
const EPOCH_LIMIT = 8.64e15 - 2 * DAY_MS;
/** Days and times kept per format; beyond that, values are formatted as they come. */
const MAX_DAYS = 200_000;
const MAX_TIMES = 86_400;
const MAX_WRITERS = 12;
const MAX_SPANS = 4096;

const DATE_PARTS = new Set(['era', 'year', 'relatedYear', 'yearName', 'month', 'day', 'weekday']);
const TIME_PARTS = new Set(['hour', 'minute', 'second', 'dayPeriod']);

/** The offset of local time from UTC at a moment, in milliseconds; undefined when not known. */
type Clock = (epoch: number) => number | undefined;

const scratch = new Date(0);

/**
 * A format that writes the local fields of a moment in a zone as plain numbers: what `Intl`
 * itself takes the local time of a moment to be. Null when it cannot be made.
 */
function probeOf(zone: string | undefined): Intl.DateTimeFormat | null {
  try {
    return new Intl.DateTimeFormat('en-US-u-ca-gregory-nu-latn', {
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
    return null;
  }
}

const checked = new Date(0);

/**
 * Whether `Intl` puts a moment at the local date and time that an offset puts it at: the
 * fields the probe writes against the fields of the moment moved by the offset.
 */
function agrees(probe: Intl.DateTimeFormat, epoch: number, offset: number): boolean {
  checked.setTime(epoch + offset);
  const year = checked.getUTCFullYear();
  const want: Record<string, number> = {
    year: year > 0 ? year : 1 - year,
    month: checked.getUTCMonth() + 1,
    day: checked.getUTCDate(),
    hour: checked.getUTCHours(),
    minute: checked.getUTCMinutes(),
    second: checked.getUTCSeconds(),
  };
  let seen = 0;
  for (const part of probe.formatToParts(epoch)) {
    if (part.type === 'era') {
      if ((part.value === 'AD') !== year > 0) return false;
    } else if (part.type in want) {
      if (Number(part.value) !== want[part.type]) return false;
      seen++;
    }
  }
  return seen === 6;
}

/** The system's zone: `Date` answers for it, with the rules `Intl` uses for the default zone. */
const systemClock: Clock = (epoch) => {
  scratch.setTime(epoch);
  // Minutes, with a fraction where a zone once was seconds off: milliseconds are whole.
  return -Math.round(scratch.getTimezoneOffset() * 60_000);
};

interface TemporalZoned {
  offsetNanoseconds: number;
  epochMilliseconds: number;
  getTimeZoneTransition(direction: 'next' | 'previous'): TemporalZoned | null;
}
interface TemporalApi {
  Instant: {
    fromEpochMilliseconds(ms: number): { toZonedDateTimeISO(zone: string): TemporalZoned };
  };
}

/**
 * A named zone: the spans of one offset, asked of `Temporal` (which enumerates the changes of
 * a zone exactly, from the rules `Intl` formats with) as moments fall into them. Without
 * `Temporal` there is no clock for a named zone.
 */
function zoneClock(zone: string): Clock | null {
  const probe = probeOf(zone);
  if (!probe) return null;
  const temporal = (globalThis as { Temporal?: TemporalApi }).Temporal;
  if (!temporal || typeof temporal.Instant?.fromEpochMilliseconds !== 'function') return null;
  const at = (epoch: number) =>
    temporal.Instant.fromEpochMilliseconds(epoch).toZonedDateTimeISO(zone);
  try {
    at(0).getTimeZoneTransition('next');
  } catch {
    return null;
  }
  // Spans [from, to) in ascending order, with their offsets.
  const from: number[] = [];
  const to: number[] = [];
  const offsets: number[] = [];
  let last = -1;
  let dead = false;
  return (epoch) => {
    if (last >= 0 && epoch >= from[last] && epoch < to[last]) return offsets[last];
    if (dead) return undefined;
    let low = 0;
    let high = from.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (to[mid] <= epoch) low = mid + 1;
      else high = mid;
    }
    if (low < from.length && from[low] <= epoch) {
      last = low;
      return offsets[low];
    }
    try {
      const whole = Math.floor(epoch);
      const here = at(whole);
      const offset = here.offsetNanoseconds / 1e6;
      // The last change at or before this moment, and the first one after it.
      const before = at(whole + 1).getTimeZoneTransition('previous');
      const after = here.getTimeZoneTransition('next');
      const start = before ? before.epochMilliseconds : -Infinity;
      const end = after ? after.epochMilliseconds : Infinity;
      if (
        !Number.isInteger(offset) ||
        !(start <= whole) ||
        !(end > whole) ||
        from.length >= MAX_SPANS ||
        // What `Temporal` says of the zone is what `Intl` writes: here, and where the span
        // starts and ends.
        !agrees(probe, whole, offset) ||
        (start > -EPOCH_LIMIT && !agrees(probe, start, offset)) ||
        (end < EPOCH_LIMIT && !agrees(probe, end - 1, offset))
      ) {
        dead = true;
        return undefined;
      }
      from.splice(low, 0, start);
      to.splice(low, 0, end);
      offsets.splice(low, 0, offset);
      last = low;
      return offset;
    } catch {
      dead = true;
      return undefined;
    }
  };
}

const zoneClocks = new Map<string, Clock | null>();

function clockOf(format: Intl.DateTimeFormat, own: boolean): Clock | null {
  let zone: string;
  let system: string;
  try {
    zone = format.resolvedOptions().timeZone;
    system = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return null;
  }
  // No zone asked for is the system's zone, and so is its name.
  if (!own || zone === system) return systemClock;
  if (zone === 'UTC') return () => 0;
  const fixed = /^([+-])(\d\d):(\d\d)$/.exec(zone);
  if (fixed) {
    const offset =
      (fixed[1] === '-' ? -1 : 1) * (Number(fixed[2]) * 60 + Number(fixed[3])) * 60_000;
    return () => offset;
  }
  let clock = zoneClocks.get(zone);
  if (clock === undefined) {
    clock = zoneClock(zone);
    if (zoneClocks.size > 50) zoneClocks.clear();
    zoneClocks.set(zone, clock);
  }
  return clock;
}

/** Thrown when a writer turns out not to write what the grid shows: the caller starts over. */
export class DateWriterRetired extends Error {}

/** What is kept per format and locale, whatever the zone: the texts of days and of times. */
interface Memory {
  /** Per block of the text: whether it is of the date ('D') or of the time ('T'). */
  order: string;
  /** Types of the parts, and the signs between them: the same for every moment. */
  shape: string;
  /** The time of day a text of the time depends on: seconds when it shows them, else minutes. */
  unit: number;
  days: Map<number, string[]>;
  times: Map<number, string[]>;
  retired: boolean;
}

const memories = new Map<string, Memory>();

/** The blocks of a formatted moment: runs of date parts and of time parts, signs with them. */
function blocksOf(parts: Intl.DateTimeFormatPart[]): {
  order: string;
  shape: string;
  seconds: boolean;
  date: string[];
  time: string[];
} | null {
  let order = '';
  let shape = '';
  let seconds = false;
  const texts: string[] = [];
  let lead = '';
  for (const part of parts) {
    if (part.type === 'literal') {
      shape += `|${part.value}`;
      if (texts.length === 0) lead += part.value;
      else texts[texts.length - 1] += part.value;
      continue;
    }
    const kind = DATE_PARTS.has(part.type) ? 'D' : TIME_PARTS.has(part.type) ? 'T' : '';
    if (kind === '') return null;
    if (part.type === 'second') seconds = true;
    shape += `|\u0001${part.type}`;
    if (order.endsWith(kind)) texts[texts.length - 1] += part.value;
    else {
      order += kind;
      texts.push(texts.length === 0 ? lead + part.value : part.value);
    }
  }
  if (order === '') return null;
  const date: string[] = [];
  const time: string[] = [];
  for (let k = 0; k < order.length; k++) (order[k] === 'D' ? date : time).push(texts[k]);
  return { order, shape, seconds, date, time };
}

const same = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((text, k) => text === b[k]);

export interface DateWriter {
  /** 'D', 'T', 'DT', 'TD', or longer when date and time are written in more than two runs. */
  readonly order: string;
  /**
   * Find the local day and time of a moment: `day` and `time` are set. False when they cannot
   * be had (the moment is out of range, or its offset is not known).
   */
  locate(epoch: number): boolean;
  day: number;
  time: number;
  /** The date blocks of the located moment (`epoch` is that moment), formatted if need be. */
  dateBlocks(epoch: number): readonly string[];
  /** The time blocks of the located moment. */
  timeBlocks(epoch: number): readonly string[];
  /** The whole text of a moment; undefined when it cannot be had this way. */
  text(epoch: number): string | undefined;
}

/**
 * A writer for the dates of a column, or null when the column's dates are not written by
 * `Intl.DateTimeFormat` from the day and the time alone. `own` is whether the column names a
 * time zone; `formatter` is a format equal to the one the grid formats the column with (every
 * text it is asked for is held against `h.format`).
 */
export function dateWriter(
  h: GridHost,
  col: Col,
  formatter: Intl.DateTimeFormat,
  own: boolean,
): DateWriter | null {
  let key: string;
  let first: ReturnType<typeof blocksOf>;
  try {
    const { timeZone: _zone, ...options } = formatter.resolvedOptions();
    key = JSON.stringify(options);
    first = blocksOf(formatter.formatToParts(0));
  } catch {
    return null;
  }
  if (!first) return null;
  let memory = memories.get(key);
  if (!memory) {
    memory = {
      order: first.order,
      shape: first.shape,
      unit: first.seconds ? 1000 : 60_000,
      days: new Map(),
      times: new Map(),
      retired: false,
    };
    if (memories.size >= MAX_WRITERS) memories.clear();
    memories.set(key, memory);
  }
  if (memory.retired) return null;
  const clock = clockOf(formatter, own);
  if (!clock) return null;
  // The system's zone is asked for as the column's format asks for it: by no name. (A system
  // without a zone reports one that cannot be asked for by name, "Etc/Unknown".)
  let probe: Intl.DateTimeFormat | null = null;
  try {
    probe = probeOf(clock === systemClock ? undefined : formatter.resolvedOptions().timeZone);
  } catch {
    probe = null;
  }
  if (!probe) return null;
  const local = probe;
  // The moment that was located last, without its fraction, and its offset.
  let at = 0;
  let offset = 0;
  let located = 0;
  const m = memory;
  const retire = (): never => {
    m.retired = true;
    m.days.clear();
    m.times.clear();
    throw new DateWriterRetired();
  };
  const two = m.order === 'DT' || m.order === 'TD';
  /**
   * The blocks of a moment whose day or time is not in the memory: formatted, held against the
   * grid's text and against what the memory holds, and remembered.
   */
  const fill = (epoch: number, day: number, time: number) => {
    const knownDay = m.days.get(day);
    const knownTime = m.times.get(time);
    // A day that is new: the clock put this moment where `Intl` puts it.
    if (!knownDay && !agrees(local, at, offset)) return retire();
    const shown = h.format(epoch, col);
    if (two && (knownDay || knownTime)) {
      // One of the two blocks is known: the grid's own text of this moment is that block and
      // the other one, which is what is left of it.
      const dayFirst = m.order === 'DT';
      const known = (knownDay ?? knownTime) as string[];
      const leads = knownDay ? dayFirst : !dayFirst;
      if (leads ? !shown.startsWith(known[0]) : !shown.endsWith(known[0])) return retire();
      const rest = leads
        ? shown.slice(known[0].length)
        : shown.slice(0, shown.length - known[0].length);
      if (rest === '') return retire();
      const date = knownDay ?? [rest];
      const hour = knownTime ?? [rest];
      if (!knownDay && m.days.size < MAX_DAYS) m.days.set(day, date);
      if (!knownTime && m.times.size < MAX_TIMES) m.times.set(time, hour);
      return { date, time: hour };
    }
    const parts = formatter.formatToParts(epoch);
    const blocks = blocksOf(parts);
    let whole = '';
    for (const part of parts) whole += part.value;
    if (!blocks || blocks.shape !== m.shape || blocks.order !== m.order) return retire();
    if (whole !== shown) return retire();
    if (
      (knownDay && !same(knownDay, blocks.date)) ||
      (knownTime && !same(knownTime, blocks.time))
    ) {
      return retire();
    }
    if (!knownDay && m.days.size < MAX_DAYS) m.days.set(day, blocks.date);
    if (!knownTime && m.times.size < MAX_TIMES) m.times.set(time, blocks.time);
    return blocks;
  };
  const writer: DateWriter = {
    order: m.order,
    day: 0,
    time: 0,
    locate(epoch) {
      if (!(epoch >= -EPOCH_LIMIT && epoch <= EPOCH_LIMIT)) return false;
      // As `Intl` takes a time value: without its fraction, towards zero.
      epoch = Math.trunc(epoch);
      const found = clock(epoch);
      if (found === undefined) return false;
      at = epoch;
      offset = found;
      // And one moment in a thousand, whatever is known of its day and its time.
      if ((++located & 1023) === 0 && !agrees(local, at, offset)) return retire();
      const moved = epoch + found;
      const day = Math.floor(moved / DAY_MS);
      writer.day = day;
      writer.time = Math.floor((moved - day * DAY_MS) / m.unit);
      return true;
    },
    dateBlocks(epoch) {
      return m.days.get(writer.day) ?? fill(epoch, writer.day, writer.time).date;
    },
    timeBlocks(epoch) {
      return m.times.get(writer.time) ?? fill(epoch, writer.day, writer.time).time;
    },
    text(epoch) {
      if (!writer.locate(epoch)) return undefined;
      const date = writer.dateBlocks(epoch);
      const time = writer.timeBlocks(epoch);
      let text = '';
      let d = 0;
      let t = 0;
      for (let k = 0; k < m.order.length; k++) text += m.order[k] === 'D' ? date[d++] : time[t++];
      return text;
    },
  };
  return writer;
}

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Two digits at a place of a text as a number; -1 when they are not two digits. */
function two(text: string, at: number): number {
  const a = text.charCodeAt(at) - 48;
  const b = text.charCodeAt(at + 1) - 48;
  return a >= 0 && a <= 9 && b >= 0 && b <= 9 ? a * 10 + b : -1;
}

/**
 * The time value of a text in one of the forms `Date.prototype.toISOString` and JSON dates
 * have, as `Date.parse` is specified to read them: `YYYY-MM-DD` (UTC), `YYYY-MM-DDTHH:mm:ssZ`
 * and `YYYY-MM-DDTHH:mm:ss.sssZ`, every element within its range. Undefined for anything else,
 * a day that its month does not have included: `Date.parse` decides those.
 */
export function isoEpoch(text: string): number | undefined {
  const length = text.length;
  if (length !== 10 && length !== 20 && length !== 24) return undefined;
  const century = two(text, 0);
  const years = two(text, 2);
  const month = two(text, 5);
  const day = two(text, 8);
  if (century < 0 || years < 0 || month < 1 || month > 12 || day < 1) return undefined;
  if (text.charCodeAt(4) !== 45 || text.charCodeAt(7) !== 45) return undefined;
  const year = century * 100 + years;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  if (day > (month === 2 && leap ? 29 : MONTH_DAYS[month - 1])) return undefined;
  let ms = 0;
  if (length !== 10) {
    const hour = two(text, 11);
    const minute = two(text, 14);
    const second = two(text, 17);
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) {
      return undefined;
    }
    if (text.charCodeAt(10) !== 84 || text.charCodeAt(13) !== 58 || text.charCodeAt(16) !== 58) {
      return undefined;
    }
    if (text.charCodeAt(length - 1) !== 90) return undefined;
    ms = (hour * 60 + minute) * 60_000 + second * 1000;
    if (length === 24) {
      const tenths = text.charCodeAt(20) - 48;
      const rest = two(text, 21);
      if (text.charCodeAt(19) !== 46 || tenths < 0 || tenths > 9 || rest < 0) return undefined;
      ms += tenths * 100 + rest;
    }
  }
  // Days since 1970-01-01 of a date of the proleptic Gregorian calendar.
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yearOfEra = y - era * 400;
  const dayOfYear = Math.floor((153 * (month > 2 ? month - 3 : month + 9) + 2) / 5) + day - 1;
  const dayOfEra =
    yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return (era * 146_097 + dayOfEra - 719_468) * DAY_MS + ms;
}
