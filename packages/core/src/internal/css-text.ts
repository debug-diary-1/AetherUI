/**
 * Turns style declarations into text for a `.style` property binding.
 *
 * A `style` attribute written by a template is blocked by a content security
 * policy without `'unsafe-inline'`; assigning the same text to the element's
 * `style` property is not. Empty values are dropped.
 */
export function cssText(declarations: Record<string, string>): string {
  return Object.entries(declarations)
    .filter(([, value]) => value !== '')
    .map(([name, value]) => `${name}: ${value}`)
    .join('; ');
}
