/**
 * Advanced filter and formulas slice: the tokenizer shared by the typed filter expression
 * (`adv-model.ts`) and by column formulas (`formula.ts`). Hand-written, one pass, no regular
 * expression that can backtrack over the input, and never `eval`.
 */

export interface Token {
  /**
   * `num`: a number literal (`text` is as typed). `str`: a quoted text (`text` is unquoted).
   * `ref`: a name in brackets. `word`: an identifier or keyword. `op`: an operator or punctuation.
   * `end`: the end of the input.
   */
  type: 'num' | 'str' | 'ref' | 'word' | 'op' | 'end';
  text: string;
  /** Zero-based position of the token's first character. */
  pos: number;
}

export interface LexFailure {
  failure: 'string' | 'ref' | 'char' | 'long';
  pos: number;
}

const DIGIT = /[0-9]/;
const WORD_START = /[\p{L}_]/u;
const WORD_PART = /[\p{L}\p{N}_.]/u;
const TWO_CHAR = ['!=', '<>', '<=', '>='];
const ONE_CHAR = '()+-*/%^=<>,';

/** Split `input` into tokens, ending with an `end` token; or say where it stops making sense. */
export function lex(input: string, maxTokens: number): Token[] | LexFailure {
  const out: Token[] = [];
  const n = input.length;
  let i = 0;
  while (i < n) {
    const ch = input[i];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\u00a0') {
      i++;
      continue;
    }
    if (out.length >= maxTokens) return { failure: 'long', pos: i };
    const pos = i;
    if (DIGIT.test(ch) || (ch === '.' && i + 1 < n && DIGIT.test(input[i + 1]))) {
      while (i < n && DIGIT.test(input[i])) i++;
      if (input[i] === '.') {
        i++;
        while (i < n && DIGIT.test(input[i])) i++;
      }
      if (input[i] === 'e' || input[i] === 'E') {
        let j = i + 1;
        if (input[j] === '+' || input[j] === '-') j++;
        if (j < n && DIGIT.test(input[j])) {
          while (j < n && DIGIT.test(input[j])) j++;
          i = j;
        }
      }
      out.push({ type: 'num', text: input.slice(pos, i), pos });
      continue;
    }
    if (ch === '"' || ch === "'") {
      let text = '';
      i++;
      let closed = false;
      while (i < n) {
        if (input[i] === ch) {
          // A doubled quote stands for the quote itself.
          if (input[i + 1] === ch) {
            text += ch;
            i += 2;
            continue;
          }
          closed = true;
          i++;
          break;
        }
        text += input[i++];
      }
      if (!closed) return { failure: 'string', pos };
      out.push({ type: 'str', text, pos });
      continue;
    }
    if (ch === '[') {
      const close = input.indexOf(']', i + 1);
      if (close < 0) return { failure: 'ref', pos };
      out.push({ type: 'ref', text: input.slice(i + 1, close).trim(), pos });
      i = close + 1;
      continue;
    }
    if (WORD_START.test(ch)) {
      i++;
      while (i < n && WORD_PART.test(input[i])) i++;
      out.push({ type: 'word', text: input.slice(pos, i), pos });
      continue;
    }
    const two = input.slice(i, i + 2);
    if (TWO_CHAR.includes(two)) {
      out.push({ type: 'op', text: two, pos });
      i += 2;
      continue;
    }
    if (ONE_CHAR.includes(ch)) {
      out.push({ type: 'op', text: ch, pos });
      i++;
      continue;
    }
    return { failure: 'char', pos };
  }
  out.push({ type: 'end', text: '', pos: n });
  return out;
}
