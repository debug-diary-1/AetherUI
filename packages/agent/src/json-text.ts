export interface JsonTextLimits {
  /** Nesting of lists and objects. */
  maxDepth: number;
  /** Keys in any one object. */
  maxKeys: number;
}

export type JsonTextScan =
  | { ok: true }
  | { ok: false; reason: 'too-deep' | 'too-many-keys'; offset: number };

const QUOTE = 34;
const BACKSLASH = 92;
const COMMA = 44;
const OPEN_OBJECT = 123;
const CLOSE_OBJECT = 125;
const OPEN_LIST = 91;
const CLOSE_LIST = 93;

/**
 * Scans JSON text once, without building anything, and stops at the first object with more
 * than `maxKeys` keys or at nesting deeper than `maxDepth`. It does not check that the text is
 * valid JSON: `JSON.parse` does that afterwards. Text that passes cannot make the parser build
 * an object with more keys, or a deeper structure, than the limits allow.
 */
export function scanJsonText(text: string, limits: JsonTextLimits): JsonTextScan {
  // Per open container: the number of commas seen directly inside it, or -1 for a list.
  const commas: number[] = [];
  const length = text.length;
  for (let index = 0; index < length; index += 1) {
    const code = text.charCodeAt(index);
    if (code === QUOTE) {
      // Skip the string; a backslash hides the character after it.
      index += 1;
      while (index < length) {
        const inner = text.charCodeAt(index);
        if (inner === QUOTE) break;
        index += inner === BACKSLASH ? 2 : 1;
      }
    } else if (code === OPEN_OBJECT || code === OPEN_LIST) {
      if (commas.length >= limits.maxDepth) return { ok: false, reason: 'too-deep', offset: index };
      commas.push(code === OPEN_OBJECT ? 0 : -1);
    } else if (code === CLOSE_OBJECT || code === CLOSE_LIST) {
      commas.pop();
    } else if (code === COMMA && commas.length > 0) {
      const top = commas.length - 1;
      if (commas[top] >= 0) {
        commas[top] += 1;
        // Keys are one more than the commas between them.
        if (commas[top] >= limits.maxKeys) {
          return { ok: false, reason: 'too-many-keys', offset: index };
        }
      }
    }
  }
  return { ok: true };
}
