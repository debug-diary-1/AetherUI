/**
 * `grid.provideEditorOptions()`: the hand-over between the element and a `richSelect` editor that
 * asked for its choices. Its own module, so the element does not import the editors.
 */
import { MAX_PROVIDED_OPTIONS, normalizeRichOptions } from './editors-spec.js';
import type { RichOption } from './editors-spec.js';

/** The combobox that waits for an answer to its options request, per grid element. */
export const waiting = new WeakMap<
  HTMLElement,
  { id: string; take(options: RichOption[]): void }
>();

/** `grid.provideEditorOptions()`: hand the choices to the editor that asked for them. */
export function provideOptions(
  element: HTMLElement,
  requestId: unknown,
  options: unknown,
): boolean {
  const pending = waiting.get(element);
  if (!pending || pending.id !== requestId) return false;
  pending.take(
    normalizeRichOptions(options, 'provideEditorOptions() options', MAX_PROVIDED_OPTIONS),
  );
  return true;
}
