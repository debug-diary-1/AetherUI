/**
 * Controls inside a row that act when the pointer goes down on them (the toggle of a group or
 * tree row, the Retry button of rows that failed to load) must also act on a click that no press
 * came before: `click()` from a script, and assistive technology that activates an element
 * without a pointer (voice control, switch access), send a click alone, and often one without
 * coordinates. Such a click is recognised by its target, never by where it says it happened.
 *
 * A layer keeps one tracker: `begin()` when a press starts, `acted()` when the press did the
 * control's work, and `ends()` in its click listener, which is true for the click that ends
 * such a press (the same activation, not a second one).
 */
export interface PressTracker {
  begin(): void;
  acted(): void;
  /** Whether this click ends a press that was acted on. Asked once per click. */
  ends(): boolean;
}

export function pressTracker(): PressTracker {
  let pending = false;
  // The click of a press comes in the task of its `pointerup`; after that the press is over,
  // also when no click came (the pointer left the control, or the browser took the gesture).
  const over = (): void => {
    setTimeout(() => (pending = false), 0);
  };
  return {
    begin() {
      pending = false;
    },
    acted() {
      pending = true;
      window.addEventListener('pointerup', over, { once: true });
      window.addEventListener('pointercancel', over, { once: true });
    },
    ends() {
      const was = pending;
      pending = false;
      return was;
    },
  };
}

/** Whether the grid holds the focus: a click by a script must not take it from elsewhere. */
export function holdsFocus(body: HTMLElement): boolean {
  const root = body.getRootNode();
  return root instanceof ShadowRoot && root.activeElement !== null;
}

/** Whether an event came from inside an element with this class (the control itself). */
export function fromClass(event: Event, name: string): boolean {
  return event
    .composedPath()
    .some((target) => target instanceof HTMLElement && target.classList.contains(name));
}
