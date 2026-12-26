const seen = new Set<string>();

/** Report ignored or clamped input once per distinct message, so hostile input cannot flood the console. */
export function warn(message: string): void {
  if (seen.has(message)) return;
  if (seen.size > 200) seen.clear();
  seen.add(message);
  console.warn(`[ae-grid] ${message}`);
}

/** A short, safe rendering of an arbitrary value for warnings. */
export function describe(value: unknown): string {
  let text: string;
  try {
    text = typeof value === 'string' ? value : (JSON.stringify(value) ?? String(value));
  } catch {
    text = typeof value;
  }
  return text.length > 60 ? `${text.slice(0, 60)}…` : text;
}
