/**
 * Find over date columns: the count the grid gives against a count made the plain way, cell by
 * cell from a formatter of the test's own, over random data and random queries. The grid puts
 * the text of a date together from the texts of its day and its time (internal/find-dates.ts);
 * whatever it does, the count is the plain one.
 */
import { expect } from '@open-wc/testing';
import type { AeGrid, AeGridFindEventDetail } from '../src/index';
import { isoEpoch } from '../src/internal/find-dates';
import { mount } from './helpers';
import { serverGrid, settle } from './server-fake';

const DAY = 86_400_000;

/** A seeded source of random numbers in [0, 1). */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

type Style = 'full' | 'long' | 'medium' | 'short';
interface DateFormat {
  kind: 'date';
  dateStyle?: Style;
  timeStyle?: Style;
  timeZone?: string;
}

// Zones: none (the system's), UTC, offsets of 30 and 45 minutes, changes of clocks (one of
// half an hour), a day that was skipped, offsets that once had seconds, a fixed offset, and a
// name that is no zone (the grid then writes the system's).
const ZONES = [
  undefined,
  'UTC',
  'Asia/Kolkata',
  'Asia/Kathmandu',
  'Australia/Lord_Howe',
  'America/New_York',
  'Europe/London',
  'America/St_Johns',
  'Pacific/Apia',
  'Africa/Monrovia',
  'Europe/Amsterdam',
  'Pacific/Chatham',
  '+03:30',
  'Nowhere/Nothing',
];
// Month names, AM/PM and named parts of the day, digits that are not Latin, other calendars.
const LOCALES = [
  'en-US',
  'en-GB',
  'de-DE',
  'fr-FR',
  'ja-JP',
  'zh-TW',
  'ar-EG',
  'fa-IR',
  'hi-IN',
  'th-TH',
  'bn-BD',
  'he-IL',
  'ko-KR',
  'ar-SA',
  'en-US-u-hc-h23',
  'mr-IN-u-nu-deva',
  'ta-IN',
  undefined,
];
const STYLES: Array<[Style | undefined, Style | undefined]> = [
  [undefined, undefined],
  ['medium', undefined],
  ['short', undefined],
  ['long', undefined],
  ['full', undefined],
  ['medium', 'medium'],
  ['short', 'short'],
  ['long', 'short'],
  ['full', 'medium'],
  [undefined, 'medium'],
  [undefined, 'short'],
  ['medium', 'long'],
  ['short', 'full'],
];

/** Moments where clocks changed, days were skipped, and the ends of what a date can be. */
const MOMENTS = [
  0,
  Date.UTC(2021, 2, 14, 7),
  Date.UTC(2021, 10, 7, 6),
  Date.UTC(2021, 2, 28, 1),
  Date.UTC(2021, 9, 31, 1),
  Date.UTC(2021, 3, 3, 15),
  Date.UTC(2021, 9, 2, 15, 30),
  Date.UTC(2011, 11, 30, 10),
  Date.UTC(1972, 0, 7, 0, 44, 30),
  Date.UTC(1937, 5, 30, 23, 40),
  Date.UTC(1986, 0, 1),
  Date.UTC(1945, 9, 14, 18),
  -62_135_596_800_000,
  253_402_300_800_000,
];

function moment(next: () => number): number {
  const kind = next();
  if (kind < 0.5) {
    const near = MOMENTS[Math.floor(next() * MOMENTS.length)];
    return near + Math.floor((next() - 0.5) * 4 * DAY);
  }
  if (kind < 0.9) return Date.UTC(1890, 0, 1) + Math.floor(next() * 200 * 365.25 * DAY);
  return Date.UTC(-200, 0, 1) + Math.floor(next() * 12_200 * 365.25 * DAY);
}

const JUNK = [
  'not a date',
  '2020-02-30',
  '2021-13-01',
  '2020-01-01T24:00:00Z',
  'March 3, 2020',
  '2020-06-15T10:20:30',
  '2020-06-15T10:20:30+05:45',
  '',
  '12',
  'Jan',
];

/** A value of a date column: a `Date`, a number or a text, some empty, some no date at all. */
function value(next: () => number, as: number): unknown {
  const kind = next();
  if (kind < 0.03) return null;
  if (kind < 0.05) return as === 0 ? new Date(Number.NaN) : as === 1 ? Number.NaN : 'not a date';
  if (kind < 0.07 && as === 2) return JUNK[Math.floor(next() * JUNK.length)];
  if (kind < 0.08 && as === 1) return next() < 0.5 ? 8.64e15 : -8.64e15 - 1;
  const at = moment(next);
  if (as === 0) return new Date(at);
  // A number may have a fraction, on either side of zero.
  if (as === 1) return next() < 0.2 ? at + (next() - 0.5) : at;
  const iso = new Date(at).toISOString();
  const shape = next();
  if (shape < 0.2 && iso.length === 24) return iso.slice(0, 10);
  if (shape < 0.4 && iso.length === 24) return `${iso.slice(0, 19)}Z`;
  return iso;
}

function formatterOf(locale: string | undefined, format: DateFormat): Intl.DateTimeFormat {
  const options: Intl.DateTimeFormatOptions = {};
  if (format.dateStyle) options.dateStyle = format.dateStyle;
  if (format.timeStyle) options.timeStyle = format.timeStyle;
  if (!format.dateStyle && !format.timeStyle) options.dateStyle = 'medium';
  if (format.timeZone) options.timeZone = format.timeZone;
  try {
    return new Intl.DateTimeFormat(locale, options);
  } catch {
    return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
  }
}

/** What a date cell shows, the plain way: formatted when its value is a date, as it is otherwise. */
function textOf(raw: unknown, formatter: Intl.DateTimeFormat): string {
  if (raw === null || raw === undefined) return '';
  let epoch = Number.NaN;
  if (raw instanceof Date) epoch = raw.getTime();
  else if (typeof raw === 'number') epoch = raw;
  else if (typeof raw === 'string' && raw !== '') epoch = Date.parse(raw);
  if (epoch === epoch && Math.abs(epoch) <= 8.64e15) return formatter.format(epoch);
  if (raw instanceof Date) return '';
  return String(raw);
}

interface Ask {
  query: string;
  matchCase?: boolean;
  wholeCell?: boolean;
}

/** Whether a text matches, the plain way. */
function matches(text: string, ask: Ask): boolean {
  if (text === '') return false;
  if (ask.matchCase) return ask.wholeCell ? text === ask.query : text.includes(ask.query);
  const escaped = ask.query.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  return new RegExp(ask.wholeCell ? `^(?:${escaped})$` : escaped, 'iu').test(text);
}

/** The outcome of the search the grid finishes next (for `query`, when one is given). */
function finished(grid: AeGrid, query?: string): Promise<AeGridFindEventDetail> {
  return new Promise((resolve) => {
    const on = (event: Event) => {
      const detail = (event as CustomEvent<AeGridFindEventDetail>).detail;
      if (detail.searching || (query !== undefined && detail.query !== query)) return;
      grid.removeEventListener('ae-grid-find', on);
      resolve(detail);
    };
    grid.addEventListener('ae-grid-find', on);
  });
}

async function count(grid: AeGrid, ask: Ask): Promise<AeGridFindEventDetail> {
  grid.find = null;
  await grid.whenIdle();
  const done = finished(grid, ask.query);
  grid.find = { ...ask };
  return done;
}

/** A query made from the text of a cell: a piece of it, as it is or changed. */
function askFrom(texts: readonly string[], next: () => number): Ask {
  let text = '';
  for (let tries = 0; tries < 20 && text === ''; tries++) {
    text = texts[Math.floor(next() * texts.length)];
  }
  const points = [...text];
  const kind = next();
  if (kind < 0.08) return { query: text, wholeCell: true, matchCase: next() < 0.5 };
  const length = 1 + Math.floor(next() * Math.min(9, points.length));
  const from = Math.floor(next() * (points.length - length + 1));
  let piece = points.slice(from, from + length);
  if (kind < 0.3) {
    // One character replaced: mostly in no cell.
    const at = Math.floor(next() * piece.length);
    const other = [...'0123456789 ,:/.-APMapm年月日'];
    piece = piece.map((char, k) => (k === at ? other[Math.floor(next() * other.length)] : char));
  }
  let query = piece.join('');
  if (kind >= 0.3 && kind < 0.5) query = next() < 0.5 ? query.toUpperCase() : query.toLowerCase();
  if (query === '') query = '1';
  return { query, matchCase: next() < 0.35 };
}

interface Scenario {
  locale: string | undefined;
  formats: DateFormat[];
  data: Array<Record<string, unknown>>;
  columns: Array<Record<string, unknown>>;
  formatters: Intl.DateTimeFormat[];
}

/**
 * A case, from one number: `scenario(seed, rows)` makes its data and formats from
 * `random(seed * 7919)`, and its queries are `askFrom(texts, random(seed))`, in order.
 */
function scenario(seed: number, rows: number): Scenario {
  const next = random(seed * 7919);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)];
  const locale = pick(LOCALES);
  const formats: DateFormat[] = [0, 1, 2].map(() => {
    const [dateStyle, timeStyle] = pick(STYLES);
    const format: DateFormat = { kind: 'date' };
    if (dateStyle) format.dateStyle = dateStyle;
    if (timeStyle) format.timeStyle = timeStyle;
    const timeZone = pick(ZONES);
    if (timeZone) format.timeZone = timeZone;
    return format;
  });
  const data: Array<Record<string, unknown>> = [];
  for (let i = 0; i < rows; i++) {
    data.push({ id: i, a: value(next, 0), b: value(next, 1), c: value(next, 2) });
  }
  const columns = [
    { id: 'id', type: 'number', width: 80 },
    ...['a', 'b', 'c'].map((id, k) => ({ id, type: 'date', format: formats[k], width: 260 })),
  ];
  return { locale, formats, data, columns, formatters: formats.map((f) => formatterOf(locale, f)) };
}

/** Every cell's text the plain way, row by row: the id, then the three dates. */
function cellTexts(s: Scenario, idText: (id: number) => string): string[] {
  const texts: string[] = [];
  for (const row of s.data) {
    texts.push(idText(row.id as number));
    texts.push(textOf(row.a, s.formatters[0]));
    texts.push(textOf(row.b, s.formatters[1]));
    texts.push(textOf(row.c, s.formatters[2]));
  }
  return texts;
}

const plainCount = (texts: readonly string[], ask: Ask): number => {
  let found = 0;
  for (const text of texts) if (matches(text, ask)) found++;
  return found;
};

/** A case in words: what is printed when a count differs. */
function shape(seed: number, s: Scenario, path: string): string {
  return (
    `seed ${seed}, ${s.data.length} rows, counted in ${path}, locale ${String(s.locale)}, ` +
    `system zone ${new Intl.DateTimeFormat().resolvedOptions().timeZone}, ` +
    `Temporal ${typeof (globalThis as { Temporal?: unknown }).Temporal}\nformats ${JSON.stringify(s.formats)}`
  );
}

async function check(
  grid: AeGrid,
  texts: readonly string[],
  ask: Ask,
  what: string,
): Promise<void> {
  const expected = plainCount(texts, ask);
  const detail = await count(grid, ask);
  if (detail.matchCount === Math.min(expected, 10_000) && detail.capped === expected > 10_000) {
    return;
  }
  // Everything that is needed to run this one case again, and where the counts part.
  const perColumn = [0, 1, 2].map((k) =>
    plainCount(
      texts.filter((_, at) => at % 3 === k),
      ask,
    ),
  );
  expect.fail(
    `${what}\nask ${JSON.stringify(ask)}\nplain count ${expected} (per column ${perColumn.join(', ')}), ` +
      `grid said ${JSON.stringify(detail)}`,
  );
}

describe('ae-grid find over date columns', () => {
  describe('reading a JSON date without Date', () => {
    it('gives what Date.parse gives, or leaves the text to it', () => {
      const next = random(7);
      let read = 0;
      for (let i = 0; i < 40_000; i++) {
        const iso = new Date(moment(next)).toISOString();
        const texts = [iso, iso.slice(0, 10), `${iso.slice(0, 19)}Z`];
        // Texts that are almost dates: one character of a date replaced.
        const at = Math.floor(next() * iso.length);
        const other = '0123456789-:TZ. '[Math.floor(next() * 16)];
        texts.push(iso.slice(0, at) + other + iso.slice(at + 1));
        texts.push(`${iso.slice(0, at)}${other}${iso.slice(at + 1, 19)}Z`);
        texts.push(iso.slice(0, at) + other + iso.slice(at + 1, 10));
        for (const text of texts) {
          const epoch = isoEpoch(text);
          if (epoch === undefined) continue;
          read++;
          if (epoch !== Date.parse(text)) expect.fail(`${text}: ${epoch}, not ${Date.parse(text)}`);
        }
      }
      // Most of the well-formed ones were read (those of years 0 to 9999).
      expect(read).to.be.greaterThan(60_000);
      for (const text of [...JUNK, '2020-02-29', '1900-02-29', '2000-02-29', '0000-01-01']) {
        const epoch = isoEpoch(text);
        if (epoch !== undefined) expect(epoch, text).to.equal(Date.parse(text));
      }
      expect(isoEpoch('2020-02-29')).to.equal(Date.UTC(2020, 1, 29));
      expect(isoEpoch('1900-02-29')).to.equal(undefined);
      expect(isoEpoch('2020-01-01T24:00:00Z')).to.equal(undefined);
      expect(isoEpoch('2020-06-15T10:20:30')).to.equal(undefined);
    });
  });

  describe('the count is the plain count', () => {
    // Small grids are counted in one go (up to 50,000 cells).
    for (let seed = 1; seed <= 36; seed++) {
      it(`random dates, formats, zones and queries, counted in one go (${seed})`, async function () {
        this.timeout(60_000);
        const s = scenario(seed, 1500);
        const grid = await mount(
          { columns: s.columns, data: s.data, locale: s.locale, rowId: 'id' },
          { width: 1000, height: 300 },
        );
        await grid.whenIdle();
        const idText = (id: number) => grid.getCellElement(id, 'id')?.textContent ?? String(id);
        // The plain texts are the texts of the cells on display: the test's formatter is the grid's.
        const texts = cellTexts(s, (id) => (id < 8 ? idText(id) : ''));
        for (let row = 0; row < 8; row++) {
          for (const [k, id] of ['a', 'b', 'c'].entries()) {
            expect(grid.getCellElement(row, id)?.textContent, `${seed} ${row} ${id}`).to.equal(
              texts[row * 4 + 1 + k],
            );
          }
        }
        const dates = texts.filter((_, k) => k % 4 !== 0);
        const what = shape(seed, s, 'one go');
        const next = random(seed);
        for (let q = 0; q < 14; q++) {
          const ask = askFrom(dates, next);
          await check(
            grid,
            dates,
            { ...ask, columns: ['a', 'b', 'c'] } as Ask,
            `${what} query ${q}`,
          );
        }
      });
    }

    // Larger ones in slices.
    for (let seed = 101; seed <= 104; seed++) {
      it(`random dates, formats, zones and queries, counted in slices (${seed})`, async function () {
        this.timeout(90_000);
        const s = scenario(seed, 18_000);
        const grid = await mount(
          { columns: s.columns, data: s.data, locale: s.locale, rowId: 'id' },
          { width: 1000, height: 300 },
        );
        await grid.whenIdle();
        const dates = cellTexts(s, () => '').filter((_, k) => k % 4 !== 0);
        const what = shape(seed, s, 'slices');
        const next = random(seed);
        for (let q = 0; q < 10; q++) {
          const ask = askFrom(dates, next);
          await check(
            grid,
            dates,
            { ...ask, columns: ['a', 'b', 'c'] } as Ask,
            `${what} query ${q}`,
          );
        }
      });
    }

    it('reads a number with a fraction as the formatter does: towards zero', async () => {
      const format: DateFormat = {
        kind: 'date',
        dateStyle: 'short',
        timeStyle: 'medium',
        timeZone: 'UTC',
      };
      const formatter = formatterOf('en-GB', format);
      const data: Array<{ id: number; at: number }> = [];
      for (let second = -40; second <= 40; second++) {
        for (const fraction of [-0.9, -0.5, -0.1, 0, 0.1, 0.5, 0.9]) {
          data.push({ id: data.length, at: second * 1000 + fraction });
        }
      }
      const grid = await mount(
        { columns: [{ id: 'at', type: 'date', format, width: 300 }], data, locale: 'en-GB' },
        { width: 600, height: 300 },
      );
      await grid.whenIdle();
      const texts = data.map((row) => textOf(row.at, formatter));
      for (const query of ['00:00:00', '23:59:59', '00:00:01', '23:59:40', '1969', '00:00:39']) {
        await check(grid, texts, { query }, 'fractions');
      }
      // Half a millisecond before 1970 is 1970 to a formatter; a whole one is not.
      expect(plainCount(texts, { query: '00:00:00' })).to.equal(10);
    });

    it('also where the zone of a column cannot be asked for its changes', async function () {
      this.timeout(60_000);
      const holder = globalThis as { Temporal?: unknown };
      const kept = holder.Temporal;
      const s = scenario(4242, 1500);
      const what = shape(4242, s, 'one go, no Temporal');
      // A zone no other test names, so that nothing is remembered about it.
      s.formats[0].timeZone = 'America/Sao_Paulo';
      s.formats[1].timeZone = 'Asia/Tehran';
      s.formatters = s.formats.map((f) => formatterOf(s.locale, f));
      try {
        delete holder.Temporal;
        const grid = await mount(
          { columns: s.columns, data: s.data, locale: s.locale, rowId: 'id' },
          { width: 1000, height: 300 },
        );
        await grid.whenIdle();
        const dates = cellTexts(s, () => '').filter((_, k) => k % 4 !== 0);
        const next = random(99);
        for (let q = 0; q < 12; q++) {
          await check(
            grid,
            dates,
            { ...askFrom(dates, next), columns: ['a', 'b', 'c'] } as Ask,
            `${what} (queries from random(99)) query ${q}`,
          );
        }
      } finally {
        holder.Temporal = kept;
      }
    });
  });

  describe('what a search formats', () => {
    it('formats a day and a time once, not every date of a column', async function () {
      this.timeout(60_000);
      const next = random(5);
      const data: Array<Record<string, unknown>> = [];
      for (let i = 0; i < 30_000; i++) {
        const at = Date.UTC(2019, 0, 1) + Math.floor(next() * 1500 * DAY);
        data.push({
          id: i,
          day: new Date(at),
          stamp: at + 1,
          zoned: new Date(at + 2).toISOString(),
        });
      }
      const columns = [
        { id: 'day', type: 'date', width: 200 },
        {
          id: 'stamp',
          type: 'date',
          width: 260,
          format: { kind: 'date', dateStyle: 'medium', timeStyle: 'short' },
        },
        {
          id: 'zoned',
          type: 'date',
          width: 260,
          format: { kind: 'date', dateStyle: 'long', timeZone: 'Asia/Kathmandu' },
        },
      ];
      const grid = await mount({ columns, data }, { width: 1000, height: 300 });
      await grid.whenIdle();
      const formatters = (columns.map((col) => col.format ?? { kind: 'date' }) as DateFormat[]).map(
        (format) => formatterOf(undefined, format),
      );
      const texts: string[] = [];
      for (const row of data) {
        texts.push(textOf(row.day, formatters[0]));
        texts.push(textOf(row.stamp, formatters[1]));
        texts.push(textOf(row.zoned, formatters[2]));
      }
      // 90,000 dates, all different moments, and a query that could be in a date.
      const ask = { query: '31, 2047' };
      const expected = plainCount(texts, ask);
      let formatted = 0;
      const proto = Intl.DateTimeFormat.prototype;
      const format = Object.getOwnPropertyDescriptor(proto, 'format') as PropertyDescriptor;
      const parts = proto.formatToParts;
      Object.defineProperty(proto, 'format', {
        configurable: true,
        get(this: Intl.DateTimeFormat) {
          const real = (format.get as () => (date?: number | Date) => string).call(this);
          return (date?: number | Date) => {
            formatted++;
            return real(date);
          };
        },
      });
      proto.formatToParts = function counted(this: Intl.DateTimeFormat, date?: number | Date) {
        formatted++;
        return parts.call(this, date);
      };
      let detail: AeGridFindEventDetail;
      try {
        detail = await count(grid, ask);
      } finally {
        Object.defineProperty(proto, 'format', format);
        proto.formatToParts = parts;
      }
      expect(detail.matchCount).to.equal(expected);
      // 1,500 days and 1,440 minutes per column that shows them, and the cells on display.
      expect(formatted).to.be.lessThan(20_000);
    });
  });

  describe('after the data changed', () => {
    const format: DateFormat = {
      kind: 'date',
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Australia/Lord_Howe',
    };
    const formatter = formatterOf('en-AU', format);
    const columns = [
      { id: 'id', width: 90 },
      { id: 'when', type: 'date', format, width: 260, editable: true },
    ];
    const rowsOf = (seed: number, rows: number) => {
      const next = random(seed);
      return Array.from({ length: rows }, (_, i) => ({
        id: `r${i}`,
        when: new Date(Date.UTC(2021, 9, 2, 12) + Math.floor(next() * 3 * DAY)) as unknown,
      }));
    };
    const plain = (data: ReadonlyArray<{ when: unknown }>, query: string) =>
      plainCount(
        data.map((row) => textOf(row.when, formatter)),
        { query },
      );

    it('counts an edit, its undo and its redo', async () => {
      const data = rowsOf(11, 400);
      const grid = await mount(
        { columns, data, locale: 'en-AU', rowId: 'id' },
        { width: 600, height: 300 },
      );
      await grid.whenIdle();
      const query = '1985';
      expect((await count(grid, { query, columns: ['when'] } as Ask)).matchCount).to.equal(0);
      // A date of another year, another day and another time than any the search has seen.
      let done = finished(grid);
      grid.applyEdits([
        { rowId: 'r7', columnId: 'when', value: new Date(Date.UTC(1985, 4, 5, 3, 21)) },
        { rowId: 'r9', columnId: 'when', value: '1985-12-30T13:59:00Z' },
        { rowId: 'r11', columnId: 'when', value: 'in 1985, some day' },
      ]);
      expect((await done).matchCount).to.equal(3);
      expect(plain(data, query)).to.equal(3);
      done = finished(grid);
      expect(grid.undo()).to.equal(true);
      expect((await done).matchCount).to.equal(0);
      expect(plain(data, query)).to.equal(0);
      done = finished(grid);
      expect(grid.redo()).to.equal(true);
      expect((await done).matchCount).to.equal(3);
      // The earliest and the latest date of the column are other ones now, too.
      done = finished(grid);
      grid.applyEdits([
        { rowId: 'r0', columnId: 'when', value: new Date(Date.UTC(1985, 0, 1)) },
        { rowId: 'r399', columnId: 'when', value: new Date(Date.UTC(2985, 0, 1)) },
      ]);
      expect((await done).matchCount).to.equal(plain(data, query));
      expect(plain(data, query)).to.equal(4);
    });

    it('counts new data, and rows put in and taken out', async () => {
      const data = rowsOf(12, 300);
      const grid = await mount(
        { columns, data, locale: 'en-AU', rowId: 'id' },
        { width: 600, height: 300 },
      );
      await grid.whenIdle();
      const query = 'oct 2021, 1';
      const first = await count(grid, { query, columns: ['when'] } as Ask);
      expect(first.matchCount).to.equal(plain(data, query));
      expect(first.matchCount).to.be.greaterThan(10);
      const more = [
        ...data.slice(40),
        ...rowsOf(13, 200).map((row, i) => ({ ...row, id: `n${i}` })),
      ];
      let done = finished(grid);
      grid.data = more;
      expect((await done).matchCount).to.equal(plain(more, query));
      const other = rowsOf(14, 500);
      done = finished(grid);
      grid.data = other;
      const last = await done;
      expect(last.matchCount).to.equal(plain(other, query));
      expect(plain(other, query)).to.not.equal(plain(more, query));
    });

    it('counts the rows a server sent, the ones that arrive later, and the ones it changed', async () => {
      const table = rowsOf(15, 600).map((row) => ({
        ...row,
        when: (row.when as Date).toISOString(),
      }));
      const { grid, server } = await serverGrid(table, {}, { columns, locale: 'en-AU' });
      const loaded = () => {
        const rows: Array<{ when: unknown }> = [];
        for (let i = 0; i < grid.rowCount; i++) {
          const info = grid.getRow(i);
          if (info && info.data) rows.push(info.data as { when: unknown });
        }
        return rows;
      };
      const query = '3 Oct 2021';
      const first = await count(grid, { query, columns: ['when'] } as Ask);
      const before = loaded().length;
      expect(before).to.be.greaterThan(0);
      expect(before).to.be.lessThan(600);
      expect(first.matchCount).to.equal(plain(loaded(), query));
      // Rows further down arrive.
      let done = finished(grid);
      grid.scrollToRow(450);
      await settle(grid, server);
      const second = await done;
      expect(loaded().length).to.be.greaterThan(before);
      expect(second.matchCount).to.equal(plain(loaded(), query));
      expect(second.matchCount).to.be.greaterThan(first.matchCount);
      // The server changed a loaded row: a date the search has not seen.
      const target = loaded().find((row) => !matches(textOf(row.when, formatter), { query })) as {
        id: string;
      };
      done = finished(grid);
      grid.applyRowChanges({ update: [{ id: target.id, when: '2021-10-03T05:00:00Z' }] });
      const third = await done;
      expect(third.matchCount).to.equal(second.matchCount + 1);
      expect(third.matchCount).to.equal(plain(loaded(), query));
    });
  });
});

describe('ae-grid find: a date writer that is retired while "next" is looking', () => {
  // One day per row, so every row is a day the search has not seen; the one match is far down.
  const ROWS = 30_000;
  const TARGET = 26_000;
  const data = Array.from({ length: ROWS }, (_, i) => ({
    id: i,
    when:
      i === TARGET
        ? new Date(Date.UTC(1905, 6, 4, 12))
        : new Date(Date.UTC(1960, 0, 1, 12) + i * DAY),
    note: 'x',
  }));
  // A format per case: a writer that was retired stays retired, for that format.
  const columnsOf = (dateStyle: string) => [
    { id: 'id', type: 'number', width: 90 },
    { id: 'when', type: 'date', width: 200, format: { kind: 'date', dateStyle } },
    { id: 'note', width: 90 },
  ];

  /** Every slice of a walk ends at its first look at the clock: a walk takes many tasks. */
  function fastClock(): () => void {
    const real = performance.now;
    let skew = 0;
    performance.now = function now(this: Performance) {
      skew += 10;
      return real.call(performance) + skew;
    };
    return () => {
      performance.now = real;
    };
  }

  /**
   * From now on the system's clock is an hour off what `Intl` writes: the writer of the
   * column finds out at the next day it has not seen, and is retired.
   */
  function wrongClock(): { asked: () => number; restore: () => void } {
    const real = Date.prototype.getTimezoneOffset;
    let asked = 0;
    Date.prototype.getTimezoneOffset = function offset(this: Date) {
      asked++;
      return real.call(this) + 60;
    };
    return {
      asked: () => asked,
      restore: () => {
        Date.prototype.getTimezoneOffset = real;
      },
    };
  }

  for (const [name, go, dateStyle, text] of [
    ['next', (grid: AeGrid) => grid.findNext(), 'medium', 'Jul 4, 1905'],
    ['previous', (grid: AeGrid) => grid.findPrevious(), 'long', 'July 4, 1905'],
  ] as const) {
    it(`goes to the match all the same: ${name}`, async function () {
      this.timeout(60_000);
      const grid = await mount(
        { columns: columnsOf(dateStyle), data, rowId: 'id', locale: 'en-US' },
        { width: 600, height: 300 },
      );
      await grid.whenIdle();
      grid.focusCell(0, 'id');
      await grid.whenIdle();
      const events: AeGridFindEventDetail[] = [];
      grid.addEventListener('ae-grid-find', (event) =>
        events.push((event as CustomEvent<AeGridFindEventDetail>).detail),
      );
      const restoreClock = fastClock();
      let clock: ReturnType<typeof wrongClock> | null = null;
      try {
        // (Two columns: more cells than are counted in one go.)
        grid.find = { query: text, columns: ['when', 'note'] };
        go(grid);
        // The count and the walk have both begun, and neither is done.
        expect(events.some((detail) => !detail.searching)).to.equal(false);
        clock = wrongClock();
        for (let i = 0; i < 400; i++) {
          const last = events.at(-1);
          if (last && !last.searching && last.current) break;
          await new Promise((resolve) => setTimeout(resolve, 25));
        }
      } finally {
        restoreClock();
        clock?.restore();
      }
      await grid.whenIdle();
      // The writer was asked with the wrong clock (and so was retired), and the walk arrived.
      expect((clock as ReturnType<typeof wrongClock>).asked()).to.be.greaterThan(0);
      const last = events.at(-1) as AeGridFindEventDetail;
      expect(last.searching).to.equal(false);
      expect(last.matchCount).to.equal(1);
      expect(
        last.current === null ? 'none' : `${last.current.rowIndex}:${last.current.columnId}`,
      ).to.equal(`${TARGET}:when`);
      const active = grid.shadowRoot?.querySelector('[role="gridcell"][tabindex="0"]');
      expect(active?.textContent).to.equal(text);
    });
  }
});
