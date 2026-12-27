/**
 * Real input for tests: wheel steps, touch points and media features go through the browser, by
 * way of the `ae-grid-input` command of web-test-runner.config.mjs. Synthetic DOM events cannot
 * scroll, pan or change what a media query matches.
 */

type Input =
  | { type: 'wheel'; x: number; y: number; deltaX?: number; deltaY?: number }
  | {
      type: 'touch';
      phase: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel';
      x?: number;
      y?: number;
    }
  | { type: 'pointer'; phase: 'down' | 'move' | 'up'; x?: number; y?: number; steps?: number }
  | { type: 'mouse'; x: number; y: number; button?: 'left' | 'right' | 'none'; count?: 2 }
  | { type: 'drag'; x: number; y: number; toX: number; toY: number; steps?: number }
  | { type: 'key'; key: string }
  | { type: 'heap' }
  | { type: 'viewport'; width?: number; height?: number }
  | {
      type: 'media';
      forcedColors?: 'active' | 'none';
      reducedMotion?: 'reduce' | 'no-preference';
      colorScheme?: 'light' | 'dark';
    };

interface Socket {
  sendMessageWaitForResponse(message: unknown): Promise<{ executed: boolean; result: unknown }>;
}

async function ask(payload: Input): Promise<unknown> {
  const sessionId = new URL(window.location.href).searchParams.get('wtr-session-id');
  // The path is the test runner's own module; a variable keeps tools from resolving it.
  const path = '/__web-dev-server__web-socket.js';
  const socket = (await import(path)) as Socket;
  const response = await socket.sendMessageWaitForResponse({
    type: 'wtr-command',
    sessionId,
    command: 'ae-grid-input',
    payload,
  });
  if (!response.executed) throw new Error('The ae-grid-input command is not installed');
  return response.result;
}

async function send(payload: Input): Promise<void> {
  await ask(payload);
}

export interface Heap {
  /** DOM nodes that are alive, in a document or not. */
  nodes: number;
  /** Event listeners that are alive. */
  listeners: number;
  /** Bytes of the JavaScript heap in use. */
  used: number;
}

/** Collect garbage, then count what is still alive in the page. */
export const heap = () => ask({ type: 'heap' }) as Promise<Heap>;

export const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** One wheel step of `deltaY` CSS pixels with the pointer at a point of the page. */
export const wheel = (x: number, y: number, deltaY: number, deltaX = 0) =>
  send({ type: 'wheel', x: Math.round(x), y: Math.round(y), deltaX, deltaY });

export const touchStart = (x: number, y: number) =>
  send({ type: 'touch', phase: 'touchStart', x: Math.round(x), y: Math.round(y) });

export const touchMove = (x: number, y: number) =>
  send({ type: 'touch', phase: 'touchMove', x: Math.round(x), y: Math.round(y) });

export const touchEnd = () => send({ type: 'touch', phase: 'touchEnd' });

/** The system takes the touch away (a gesture of its own began): `pointercancel`, no release. */
export const touchCancel = () => send({ type: 'touch', phase: 'touchCancel' });

/** Press the real left mouse button at a point of the page and keep it down. */
export const mouseDown = (x: number, y: number) =>
  send({ type: 'pointer', phase: 'down', x: Math.round(x), y: Math.round(y) });

/** Move the real mouse to a point, in steps, with the buttons as they are. */
export const mouseTo = (x: number, y: number, steps = 1) =>
  send({ type: 'pointer', phase: 'move', x: Math.round(x), y: Math.round(y), steps });

/** Release the real left mouse button where the pointer is. */
export const mouseUp = () => send({ type: 'pointer', phase: 'up' });

/** Move a finger that is down from one point to another in steps, a frame apart. */
export async function touchDrag(
  from: [number, number],
  to: [number, number],
  steps = 8,
): Promise<void> {
  for (let i = 1; i <= steps; i++) {
    await touchMove(
      from[0] + ((to[0] - from[0]) * i) / steps,
      from[1] + ((to[1] - from[1]) * i) / steps,
    );
    await pause(16);
  }
}

/** Resize the window; call without a size to go back to the size a test page starts with. */
export const viewport = (width?: number, height?: number) =>
  send({ type: 'viewport', width, height });

/** Emulate media features; call with `{}` to reset. */
export const media = (features: Omit<Extract<Input, { type: 'media' }>, 'type'>) =>
  send({ type: 'media', ...features });

/** A real mouse click at a point of the page; the right button asks for the context menu. */
export const mouseClick = (x: number, y: number, button: 'left' | 'right' = 'left') =>
  send({ type: 'mouse', x: Math.round(x), y: Math.round(y), button });

/** Move the real mouse pointer to a point of the page. */
export const mouseMove = (x: number, y: number) =>
  send({ type: 'mouse', x: Math.round(x), y: Math.round(y), button: 'none' });

/** A real key press (for example `Control+f`, `F3`, `Shift+F10`), sent to whatever has focus. */
export const keyPress = (key: string) => send({ type: 'key', key });

/** Quick slice: a real double click with the left button at a point of the page. */
export const mouseDouble = (x: number, y: number) =>
  send({ type: 'mouse', x: Math.round(x), y: Math.round(y), button: 'left', count: 2 });

/** Quick slice: press the left button at one point, move to another in steps, and release. */
export const mouseDrag = (from: [number, number], to: [number, number], steps = 8) =>
  send({
    type: 'drag',
    x: Math.round(from[0]),
    y: Math.round(from[1]),
    toX: Math.round(to[0]),
    toY: Math.round(to[1]),
    steps,
  });
