import { expect, type Page } from '@playwright/test';

/**
 * Opening a story for a flow: wait until its play function is done, and fail the flow there
 * when the play function threw.
 *
 * A play function that throws leaves the story in a state it never describes (an open editor,
 * half a selection), and Storybook still ends the render in the `finished` phase without its
 * error display. A flow that started from there would fail later at an assertion that has
 * nothing to do with the cause, so the failure is reported here, with the play's own message.
 */

interface PlayWindow {
  __STORYBOOK_ADDONS_CHANNEL__?: { on(event: string, listener: (payload: unknown) => void): void };
  __STORYBOOK_PREVIEW__?: { currentRender?: { phase?: string } };
  __storyPlayErrors?: string[];
}

const PLAY_ERROR_EVENTS = [
  'playFunctionThrewException',
  'unhandledErrorsWhilePlaying',
  'storyThrewException',
  'storyErrored',
];

/** Call before `page.goto()`: records what the story's render and play report as thrown. */
export async function watchStoryPlay(page: Page): Promise<void> {
  await page.addInitScript((events: string[]) => {
    const view = window as unknown as PlayWindow;
    view.__storyPlayErrors = [];
    const describe = (payload: unknown): string => {
      const first = Array.isArray(payload) ? payload[0] : payload;
      if (first && typeof first === 'object' && 'message' in first) {
        return String((first as { message: unknown }).message);
      }
      return String(first);
    };
    const listen = (): boolean => {
      const channel = view.__STORYBOOK_ADDONS_CHANNEL__;
      if (!channel) return false;
      for (const event of events) {
        channel.on(event, (payload) =>
          view.__storyPlayErrors?.push(`${event}: ${describe(payload)}`),
        );
      }
      return true;
    };
    // The channel is made when the preview starts, long before a story plays.
    if (!listen()) {
      const timer = setInterval(() => {
        if (listen()) clearInterval(timer);
      }, 1);
    }
  }, PLAY_ERROR_EVENTS);
}

/** Call after `page.goto()`: resolves when the play function is done, and fails if it threw. */
export async function storyPlayed(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const phase = (window as unknown as PlayWindow).__STORYBOOK_PREVIEW__?.currentRender?.phase;
    return phase === 'completed' || phase === 'finished' || phase === 'errored';
  });
  const errors = await page.evaluate(() => (window as unknown as PlayWindow).__storyPlayErrors);
  expect(errors, 'the story rendered and its play function ran without throwing').toEqual([]);
  await expect(page.locator('body.sb-show-errordisplay')).toHaveCount(0);
}
