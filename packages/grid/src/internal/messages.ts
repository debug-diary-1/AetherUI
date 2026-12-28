/**
 * Localisation slice: every string the grid shows or announces comes from one table.
 *
 * A message is plain text with `{name}` placeholders. `grid.messages = { key: 'text' }` overrides
 * entries; it is data (no functions, no HTML: text is always set as text). A message used with a
 * `count` can have plural variants keyed `key#one`, `key#few`, … (the categories of
 * `Intl.PluralRules` for the grid's locale); the plain key is the fallback. Parameters are written
 * as given: a caller that wants digit grouping formats the number and names the count that picks
 * the plural form separately.
 */
import type { featureMessages } from '../messages/all-features.js';
import { coreMessages } from '../messages/core.js';
import { warn as report } from './warn.js';

/** Longest override text that is kept; longer text is cut. */
export const MAX_MESSAGE_LENGTH = 500;

const PLURALS = ['zero', 'one', 'two', 'few', 'many', 'other'];

/** The default (English) texts that are loaded: the core's, and those a feature registered. */
const defaults: Record<string, string> = { ...coreMessages };
/** Counts the registrations, so that a table can tell that texts arrived after it was filled. */
let generation = 0;

/**
 * Add the default texts of a feature. Its entry point does (`src/features/`), so a page that does
 * not import the feature does not download its texts. A grid whose `messages` named one of the
 * keys before the feature arrived takes the override up then.
 */
export function registerMessages(texts: Readonly<Record<string, string>>): void {
  let added = false;
  for (const key in texts) {
    if (Object.prototype.hasOwnProperty.call(defaults, key)) continue;
    defaults[key] = texts[key];
    added = true;
  }
  if (added) generation++;
}

let snapshot: Readonly<Record<string, string>> | null = null;
let snapshotOf = -1;

/** Every loaded message key with its default text, as a frozen object. */
export function defaultMessages(): Readonly<Record<string, string>> {
  if (!snapshot || snapshotOf !== generation) {
    snapshot = Object.freeze({ ...defaults });
    snapshotOf = generation;
  }
  return snapshot;
}

/**
 * The name of a message: the core's keys and those of every feature, loaded or not. The texts
 * of the features are imported for their type only.
 */
export type MessageKey = keyof typeof coreMessages | keyof typeof featureMessages;
/**
 * What fills the placeholders. A **number** is a quantity or a position (rows, cells, a page, a
 * place in a list): the grid writes it with the digits and the grouping of its locale, the same
 * in every text it shows or announces. Whatever is not one (a cell's value, a year, an id, a
 * bound that is compared with what the user typed) is passed as the text it is to be read as.
 */
export type MessageParams = Record<string, string | number>;
/**
 * Look a message up and fill its placeholders. `plural` is the number that picks a plural variant;
 * it defaults to `params.count` when that is a number.
 */
export type Msg = (key: MessageKey, params?: MessageParams, plural?: number) => string;

function fill(
  text: string,
  params: MessageParams | undefined,
  written: (value: number) => string = String,
): string {
  if (!params || text.indexOf('{') < 0) return text;
  return text.replace(/\{([A-Za-z0-9_]{1,32})\}/g, (whole, name: string) => {
    if (!Object.prototype.hasOwnProperty.call(params, name)) return whole;
    const value = params[name];
    return typeof value === 'number' ? written(value) : String(value);
  });
}

/** The messages of one grid: the defaults plus the validated overrides. */
export class MessageTable {
  private custom = new Map<string, string>();
  private rules: Intl.PluralRules | null = null;
  private localeTag: string | undefined;

  get locale(): string | undefined {
    return this.localeTag;
  }

  set locale(value: string | undefined) {
    if (value === this.localeTag) return;
    this.localeTag = value;
    this.rules = null;
    this.numbers = null;
  }

  private numbers: Intl.NumberFormat | null = null;

  /** A quantity in a message: as the locale writes numbers, with its grouping. */
  private written = (value: number): string => {
    if (value !== value || value === Infinity || value === -Infinity) return String(value);
    try {
      this.numbers ??= new Intl.NumberFormat(this.localeTag);
      return this.numbers.format(value);
    } catch {
      // An unusable locale: the plain number.
      return String(value);
    }
  };

  /** What `set` was last given, and the texts that were loaded then. */
  private input: unknown;
  private filledAt = generation;

  /**
   * Replace the overrides. Unknown keys, non-strings and over-long text are dropped or cut. The
   * key of a feature that is not loaded is unknown until its texts arrive; `quiet` is that second
   * reading, which repeats no warning.
   */
  set(input: unknown, quiet = false): void {
    const warn = quiet ? () => {} : report;
    this.input = input;
    this.filledAt = generation;
    this.custom.clear();
    if (input === undefined || input === null) return;
    if (typeof input !== 'object' || Array.isArray(input)) {
      warn('messages must be an object of message texts; using the defaults');
      return;
    }
    const raw = input as Record<string, unknown>;
    const unknown: string[] = [];
    // At most every known key in every plural form: a bound that does not depend on the input.
    const limit = Object.keys(defaults).length * (PLURALS.length + 1);
    let seen = 0;
    for (const key in raw) {
      if (!Object.prototype.hasOwnProperty.call(raw, key)) continue;
      if (++seen > limit) {
        warn('messages has too many entries; the rest were ignored');
        break;
      }
      const hash = key.indexOf('#');
      const base = hash < 0 ? key : key.slice(0, hash);
      const known =
        Object.prototype.hasOwnProperty.call(defaults, base) &&
        (hash < 0 || PLURALS.includes(key.slice(hash + 1)));
      if (!known) {
        if (unknown.length < 5) unknown.push(key.slice(0, 40));
        continue;
      }
      const value = raw[key];
      if (typeof value !== 'string') {
        warn(`messages.${key} must be a string and was ignored`);
        continue;
      }
      if (value.length > MAX_MESSAGE_LENGTH) {
        warn(`messages.${key} is longer than ${MAX_MESSAGE_LENGTH} characters and was cut`);
      }
      this.custom.set(key, value.slice(0, MAX_MESSAGE_LENGTH));
    }
    if (unknown.length) {
      warn(
        `messages has keys that are unknown, or belong to a feature that is not loaded, and were ignored: ${unknown.join(', ')}`,
      );
    }
  }

  /** The overrides as plain JSON. */
  get(): Record<string, string> {
    if (this.filledAt !== generation && this.input != null) this.set(this.input, true);
    const out: Record<string, string> = {};
    for (const [key, value] of this.custom) out[key] = value;
    return out;
  }

  text: Msg = (key, params, plural) => {
    // Texts of a feature arrived since the overrides were read: read them again.
    if (this.filledAt !== generation && this.input != null) this.set(this.input, true);
    let text: string | undefined;
    const count = plural ?? (params ? params.count : undefined);
    if (typeof count === 'number') {
      let category = 'other';
      try {
        this.rules ??= new Intl.PluralRules(this.localeTag);
        category = this.rules.select(count);
      } catch {
        // An unusable locale: the plain key is used.
      }
      const plural = `${key}#${category}`;
      // An override of the plain key replaces the default's plural variants too.
      text = this.custom.get(plural) ?? (this.custom.has(key) ? undefined : defaults[plural]);
    }
    text ??= this.custom.get(key) ?? defaults[key];
    if (text === undefined) {
      // A text of a feature, asked for without it: the key is shown, and the report says why.
      report(`the message "${key}" belongs to a feature that is not loaded`);
      text = key;
    }
    return fill(text, params, this.written);
  };
}

/** The default messages, for code that runs without a grid (tests of pure modules). */
export const defaultMsg: Msg = (key, params, plural) =>
  fill(
    ((plural ?? params?.count) === 1 ? defaults[`${key}#one`] : undefined) ?? defaults[key],
    params,
  );
