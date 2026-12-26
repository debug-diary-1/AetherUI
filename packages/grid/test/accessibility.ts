/**
 * Accessibility checks for the tests: what the browser itself computed for an element (through
 * the `ae-grid-input` command of web-test-runner.config.mjs), the scan of a grid with the rules
 * the evaluation ran, and color contrast from computed colors.
 */
import { expect } from '@open-wc/testing';
import type { AeGrid } from '../src/index';
import { media } from './input';

export interface Accessible {
  /** True when the element is not in the accessibility tree. */
  ignored: boolean;
  role: string;
  /** The accessible name the browser computed. */
  name: string;
  /** The accessible description the browser computed. */
  description: string;
  /** States and properties by name (`selected`, `expanded`, `activedescendant`, …). */
  states: Record<string, unknown>;
}

interface Socket {
  sendMessageWaitForResponse(message: unknown): Promise<{ executed: boolean; result: unknown }>;
}

/** The element as the browser's accessibility tree has it. */
export async function accessibleNode(element: Element): Promise<Accessible> {
  const sessionId = new URL(window.location.href).searchParams.get('wtr-session-id');
  // The path is the test runner's own module; a variable keeps tools from resolving it.
  const path = '/__web-dev-server__web-socket.js';
  const socket = (await import(path)) as Socket;
  const slot = globalThis as unknown as { __aeGridAccessibilityTarget?: Element };
  slot.__aeGridAccessibilityTarget = element;
  try {
    const response = await socket.sendMessageWaitForResponse({
      type: 'wtr-command',
      sessionId,
      command: 'ae-grid-input',
      payload: { type: 'accessibility' },
    });
    if (!response.executed) throw new Error('The ae-grid-input command is not installed');
    return response.result as Accessible;
  } finally {
    delete slot.__aeGridAccessibilityTarget;
  }
}

/** The accessible name the browser computed for an element. */
export const accessibleName = async (element: Element) => (await accessibleNode(element)).name;

interface AxeResult {
  violations: Array<{
    id: string;
    nodes: Array<{ html: string; any: Array<{ message: string }> }>;
  }>;
}

/**
 * Findings of the automated scan on a grid: every default rule, and "label in name" (the
 * accessible name of a control must contain its visible text), which the default set leaves
 * out. Each finding is `rule: element: message`; an accessible grid gives `[]`.
 */
export async function scan(grid: AeGrid): Promise<string[]> {
  let engine = (window as unknown as { axe?: { run(el: Element, o: unknown): Promise<AxeResult> } })
    .axe;
  if (!engine) {
    // The assertion loads the engine.
    const probe = document.createElement('div');
    document.body.appendChild(probe);
    await expect(probe).to.be.accessible();
    probe.remove();
    engine = (window as unknown as { axe: { run(el: Element, o: unknown): Promise<AxeResult> } })
      .axe;
  }
  const result = await engine.run(grid, {
    rules: { 'label-content-name-mismatch': { enabled: true } },
  });
  return result.violations.flatMap((violation) =>
    violation.nodes.map(
      (node) =>
        `${violation.id}: ${node.html.slice(0, 120)}: ${node.any.map((check) => check.message).join(' ')}`,
    ),
  );
}

export type Scheme = 'light' | 'dark' | 'forced';
export const SCHEMES: Scheme[] = ['light', 'dark', 'forced'];

/**
 * The colors of the dark theme of `@aetherui-kit/tokens` that the grid reads, for a grid that is
 * themed the way an application themes it. (The tokens package is not a dependency of the grid.)
 */
export const DARK_TOKENS: Record<string, string> = {
  '--ae-color-primary': '#3b82f6',
  '--ae-color-success': '#10b981',
  '--ae-color-warning': '#f59e0b',
  '--ae-color-error': '#ef4444',
  '--ae-color-info': '#06b6d4',
  '--ae-text-primary': '#f9fafb',
  '--ae-text-secondary': '#d1d5db',
  '--ae-text-tertiary': '#9ca3af',
  '--ae-text-inverse': '#111827',
  '--ae-bg-primary': '#111827',
  '--ae-bg-secondary': '#1f2937',
  '--ae-bg-tertiary': '#374151',
  '--ae-border-primary': '#374151',
  '--ae-border-secondary': '#4b5563',
};

/** The same of the light theme. */
export const LIGHT_TOKENS: Record<string, string> = {
  '--ae-color-primary': '#0066cc',
  '--ae-color-success': '#28a745',
  '--ae-color-warning': '#ffc107',
  '--ae-color-error': '#dc3545',
  '--ae-color-info': '#17a2b8',
  '--ae-text-primary': '#111827',
  '--ae-text-secondary': '#4b5563',
  '--ae-text-tertiary': '#9ca3af',
  '--ae-text-inverse': '#ffffff',
  '--ae-bg-primary': '#ffffff',
  '--ae-bg-secondary': '#f9fafb',
  '--ae-bg-tertiary': '#f3f4f6',
  '--ae-border-primary': '#e5e7eb',
  '--ae-border-secondary': '#d1d5db',
};

/**
 * Show a grid in a color scheme: light, dark, or forced colors. `themed` also gives it the
 * theme tokens of that scheme; without, it has the system colors only. Call `resetScheme` when
 * done.
 */
export async function useScheme(grid: AeGrid, scheme: Scheme, themed = false): Promise<void> {
  await media(scheme === 'forced' ? { forcedColors: 'active' } : { colorScheme: scheme });
  grid.style.colorScheme = scheme === 'forced' ? '' : scheme;
  const tokens = scheme === 'dark' ? DARK_TOKENS : LIGHT_TOKENS;
  for (const name of Object.keys(DARK_TOKENS)) {
    if (themed && scheme !== 'forced') grid.style.setProperty(name, tokens[name]);
    else grid.style.removeProperty(name);
  }
  // Two frames: the emulation reaches the page, and the styles are computed again.
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

export async function resetScheme(grid?: AeGrid): Promise<void> {
  await media({});
  if (!grid) return;
  grid.style.colorScheme = '';
  for (const name of Object.keys(DARK_TOKENS)) grid.style.removeProperty(name);
}

/** A computed color as sRGB channels (0–255) and alpha, whatever notation the browser reports. */
function channels(color: string): [number, number, number, number] {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const context = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  context.clearRect(0, 0, 1, 1);
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
  // The canvas holds the color with its alpha; un-premultiplied values come back.
  return [r, g, b, a / 255];
}

function luminance([r, g, b]: [number, number, number]): number {
  const linear = (value: number): number => {
    const v = value / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** The background behind an element: its own and its ancestors' backgrounds, composited. */
function backdrop(element: Element): [number, number, number] {
  const layers: Array<[number, number, number, number]> = [];
  let node: Element | null = element;
  while (node) {
    const layer = channels(getComputedStyle(node).backgroundColor);
    if (layer[3] > 0) layers.push(layer);
    if (layer[3] >= 1) break;
    const parent: Node | null = node.parentNode;
    node = parent instanceof ShadowRoot ? parent.host : parent instanceof Element ? parent : null;
  }
  // From the back, onto the page (white where nothing opaque is found: the test page's own).
  let out: [number, number, number] = [255, 255, 255];
  for (let i = layers.length - 1; i >= 0; i--) {
    const [r, g, b, a] = layers[i];
    out = [r * a + out[0] * (1 - a), g * a + out[1] * (1 - a), b * a + out[2] * (1 - a)];
  }
  return out;
}

/**
 * The contrast ratio (WCAG) of an element's text against what is behind it, from the computed
 * colors: the text color composited over the backgrounds of the element and its ancestors.
 */
export function contrast(element: Element): number {
  const back = backdrop(element);
  const [r, g, b, a] = channels(getComputedStyle(element).color);
  const text: [number, number, number] = [
    r * a + back[0] * (1 - a),
    g * a + back[1] * (1 - a),
    b * a + back[2] * (1 - a),
  ];
  const one = luminance(text);
  const two = luminance(back);
  return (Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05);
}
