/**
 * Components slice: code the page registers under a name, for the places of the grid that data
 * alone cannot draw: cell editors, filter panels, header content, tool panels of the side bar,
 * items of the status bar, items of the context menu, and the loading and empty overlays.
 *
 * The rule is the one of the cell renderers (`cell-render.ts`): a description (columns, a view, a
 * generated document) may NAME a component, and naming one never runs code. Code runs only when
 * the page registered the name (`AeGrid.register…`, a static) AND turned the kind on for that
 * grid (`grid.allowCustom…`, a property without an attribute that is part of no JSON). Otherwise
 * the built-in behaviour applies and one console warning says so.
 *
 * This module is the registry, the validation of references, the per-grid switches and the one
 * guarded way a component's code is called. The places themselves are in `component-parts.ts`
 * (inside other layers' elements) and `components-layer.ts` (header, status bar, overlays).
 */
import { warn } from './warn.js';

export type ComponentKind =
  | 'editor'
  | 'filter'
  | 'header'
  | 'toolPanel'
  | 'statusItem'
  | 'menuItem'
  | 'overlay';

export const COMPONENT_KINDS: readonly ComponentKind[] = [
  'editor',
  'filter',
  'header',
  'toolPanel',
  'statusItem',
  'menuItem',
  'overlay',
];

/** The static that registers a kind and the property that turns it on, for warnings. */
const NAMES: Record<ComponentKind, { register: string; allow: string; noun: string }> = {
  editor: { register: 'registerCellEditor', allow: 'allowCustomEditors', noun: 'cell editor' },
  filter: { register: 'registerFilter', allow: 'allowCustomFilters', noun: 'filter' },
  header: { register: 'registerHeader', allow: 'allowCustomHeaders', noun: 'header' },
  toolPanel: {
    register: 'registerToolPanel',
    allow: 'allowCustomToolPanels',
    noun: 'tool panel',
  },
  statusItem: {
    register: 'registerStatusItem',
    allow: 'allowCustomStatusItems',
    noun: 'status item',
  },
  menuItem: { register: 'registerMenuItem', allow: 'allowCustomMenuItems', noun: 'menu item' },
  overlay: { register: 'registerOverlay', allow: 'allowCustomOverlays', noun: 'overlay' },
};

/** Hooks a kind cannot do without, besides `create`. */
const REQUIRED: Partial<Record<ComponentKind, readonly string[]>> = { editor: ['value'] };

/** Most components of one kind. */
export const MAX_COMPONENTS = 200;
/** Longest component name. */
export const MAX_COMPONENT_NAME = 100;
/** Longest JSON text of the `params` of a reference, and of a custom filter's `model`. */
export const MAX_COMPONENT_JSON = 10_000;
/** Deepest nesting of `params` and `model`. */
const MAX_JSON_DEPTH = 8;
/** Most values (members and entries, counted together) looked at in `params` or a `model`. */
const MAX_JSON_NODES = 2_000;

/**
 * What the page registers. `create` fills `context.element` and may return anything: that state
 * is handed back to `update` and `destroy`. Further members are the hooks of a kind (`value` of
 * an editor).
 */
export interface ComponentDefinition {
  create(context: unknown): unknown;
  update?(context: unknown, state: unknown): void;
  destroy?(context: unknown, state: unknown): void;
  [hook: string]: unknown;
}

const registries = new Map<ComponentKind, Map<string, ComponentDefinition>>();
for (const kind of COMPONENT_KINDS) registries.set(kind, new Map());
/** Per kind: moves whenever a name is registered, replaced or removed; places compare it. */
const versions = new Map<ComponentKind, number>();
for (const kind of COMPONENT_KINDS) versions.set(kind, 0);
const registered = (kind: ComponentKind): number => versions.get(kind) as number;
const moved = (kind: ComponentKind): void => {
  versions.set(kind, registered(kind) + 1);
};

/**
 * `AeGrid.register…()`: code, not data. The rules of `registerCellRenderer`: a name of 1 to 100
 * characters, a second registration replaces the first, `null` removes the name, at most 200
 * names of a kind. Returns whether the registry changed as asked.
 */
export function registerComponent(
  kind: ComponentKind,
  name: unknown,
  definition: unknown,
): boolean {
  const names = NAMES[kind];
  const registry = registries.get(kind) as Map<string, ComponentDefinition>;
  if (typeof name !== 'string' || name === '' || name.length > MAX_COMPONENT_NAME) {
    warn(`${names.register}(): the name must be a string of 1 to ${MAX_COMPONENT_NAME} characters`);
    return false;
  }
  if (definition === null || definition === undefined) {
    const had = registry.delete(name);
    if (had) moved(kind);
    return had;
  }
  if (
    typeof definition !== 'object' ||
    typeof (definition as ComponentDefinition).create !== 'function'
  ) {
    warn(`${names.register}(): the ${names.noun} "${name}" must be an object with a create()`);
    return false;
  }
  for (const hook of REQUIRED[kind] ?? []) {
    if (typeof (definition as ComponentDefinition)[hook] !== 'function') {
      warn(`${names.register}(): the ${names.noun} "${name}" needs a ${hook}()`);
      return false;
    }
  }
  if (!registry.has(name) && registry.size >= MAX_COMPONENTS) {
    warn(`${names.register}(): no more than ${MAX_COMPONENTS} can be registered`);
    return false;
  }
  registry.set(name, definition as ComponentDefinition);
  moved(kind);
  return true;
}

// ---------------------------------------------------------------- references as data

/** `{ kind: 'custom', name, params? }`, validated. */
export interface ComponentRef {
  readonly name: string;
  /** A bounded JSON copy of what was given, or null. */
  readonly params: unknown;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * A copy of a JSON value: own enumerable members only, plain objects, arrays, strings, finite
 * numbers, booleans and null. `undefined` when it is not JSON, nests deeper than 8 levels, holds
 * more than 2,000 values or would be longer than 10,000 characters as text. The walk stops at
 * the caps, so a cyclic or huge value costs a bounded amount of work.
 */
export function boundedJson(value: unknown): unknown {
  let nodes = 0;
  let size = 0;
  let failed = false;
  const copy = (input: unknown, depth: number): unknown => {
    if (failed) return null;
    if (++nodes > MAX_JSON_NODES || depth > MAX_JSON_DEPTH) {
      failed = true;
      return null;
    }
    if (input === null) {
      size += 4;
      return null;
    }
    switch (typeof input) {
      case 'string':
        size += input.length + 2;
        if (size > MAX_COMPONENT_JSON) failed = true;
        return input;
      case 'number':
        if (!Number.isFinite(input)) failed = true;
        size += 8;
        return input;
      case 'boolean':
        size += 5;
        return input;
      case 'object':
        break;
      default:
        failed = true;
        return null;
    }
    if (Array.isArray(input)) {
      const out: unknown[] = [];
      for (let i = 0; i < input.length && !failed; i++) out.push(copy(input[i], depth + 1));
      return out;
    }
    const proto = Object.getPrototypeOf(input) as unknown;
    if (proto !== Object.prototype && proto !== null) {
      failed = true;
      return null;
    }
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(input as object)) {
      if (failed) break;
      size += key.length + 3;
      if (size > MAX_COMPONENT_JSON) {
        failed = true;
        break;
      }
      // A data property under any name, `__proto__` included: never the prototype.
      Object.defineProperty(out, key, {
        value: copy((input as Record<string, unknown>)[key], depth + 1),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return out;
  };
  let result: unknown;
  try {
    result = copy(value, 1);
  } catch {
    // A getter or a proxy that throws.
    return undefined;
  }
  return failed || size > MAX_COMPONENT_JSON ? undefined : result;
}

export function validName(name: unknown): name is string {
  return typeof name === 'string' && name !== '' && name.length <= MAX_COMPONENT_NAME;
}

/**
 * A reference to a component as data. Null (with one warning naming `what`) when it is not
 * `{ kind: 'custom', name }`; `params` that are not bounded JSON are left out with a warning.
 */
export function normalizeRef(raw: unknown, what: string): ComponentRef | null {
  try {
    return readRef(raw, what);
  } catch {
    // A getter that throws: not data.
    warn(`${what} could not be read; it was ignored`);
    return null;
  }
}

function readRef(raw: unknown, what: string): ComponentRef | null {
  if (raw === undefined || raw === null) return null;
  if (!isObject(raw) || raw.kind !== 'custom' || !validName(raw.name)) {
    warn(
      `${what} must be { kind: "custom", name } with a name of 1 to ${MAX_COMPONENT_NAME} characters; it was ignored`,
    );
    return null;
  }
  let params: unknown = null;
  if (raw.params !== undefined && raw.params !== null) {
    params = boundedJson(raw.params);
    if (params === undefined) {
      warn(
        `${what}.params must be JSON of at most ${MAX_COMPONENT_JSON} characters; it was left out`,
      );
      params = null;
    }
  }
  return { name: raw.name, params };
}

/** A reference back as JSON, for getters. */
export function refJson(ref: ComponentRef): { kind: 'custom'; name: string; params?: unknown } {
  return ref.params === null
    ? { kind: 'custom', name: ref.name }
    : { kind: 'custom', name: ref.name, params: JSON.parse(JSON.stringify(ref.params)) };
}

// ---------------------------------------------------------------- one grid's components

/** A component that is on display: its element, and the guarded calls into the page's code. */
export interface Mounted {
  readonly kind: ComponentKind;
  readonly name: string;
  /** The element the component fills. The caller of `mount` places and removes it. */
  readonly element: HTMLElement;
  /** The object the page's code is given; the caller changes its members before `update()`. */
  readonly context: Record<string, unknown>;
  readonly alive: boolean;
  /** Whether the name still stands for the definition this component was created from. */
  readonly current: boolean;
  /** Call `update`. False when it threw: the component is then destroyed and `onFail` ran. */
  update(): boolean;
  /**
   * Call another hook of the definition. `ok` is false when there is no such hook or it threw
   * (it is then destroyed like after a failed `update`).
   */
  call(hook: string, ...args: unknown[]): { ok: boolean; value: unknown };
  /** Whether the definition has a hook. */
  has(hook: string): boolean;
  /** Call `destroy` (once) and forget the component. The caller removes the element. */
  destroy(): void;
  /**
   * Wrap an action given to the page's code: it does nothing once the component is destroyed and
   * while one of its lifecycle steps is running (an editor that commits inside `create` would
   * otherwise re-enter the code that is opening it).
   */
  action<A extends unknown[]>(run: (...args: A) => void): (...args: A) => void;
}

export interface GridComponents {
  /** The `allowCustom…` switches. */
  allowed(kind: ComponentKind): boolean;
  allow(kind: ComponentKind, on: boolean): void;
  /**
   * A number that moves when something changed for one of the kinds: its switch on this grid,
   * its registry, a component of the kind that threw, or the grid coming back to the document.
   * The places compare it and look again. Kinds do not disturb each other.
   */
  versionOf(...kinds: ComponentKind[]): number;
  /**
   * Whether a named component can be shown now. When not, says why once per grid, kind and name:
   * the kind is off, the name is not registered, or the component threw before.
   */
  available(kind: ComponentKind, name: string, where: string): boolean;
  /**
   * Create a component. Null when it is not available or `create` threw (reported once); the
   * caller then shows the built-in content. `onFail` runs when a later step throws, or when the
   * grid takes the component away itself (its kind was switched off, the grid left the
   * document), after the component was destroyed: the caller removes the element and shows the
   * built-in content.
   */
  mount(
    kind: ComponentKind,
    name: string,
    where: string,
    element: HTMLElement,
    /** Builds the context; `action` wraps the functions it hands to the page's code. */
    build: (action: Mounted['action']) => Record<string, unknown>,
    onFail?: () => void,
  ): Mounted | null;
  /** Make every place sync again at the next paint (the grid was out of the document). */
  bump(): void;
  /** Destroy every live component of the grid, or of one kind; their `onFail` runs. */
  destroyAll(kind?: ComponentKind): void;
  /** Number of live components (tests of the layer compare creates with destroys through it). */
  readonly liveCount: number;
  /** Called when a switch changes, so the grid can paint. */
  onChange: (() => void) | null;
  /** The open custom cell editor, for the layer that keeps it up to date. */
  editor: { mounted: Mounted; refresh(): void } | null;
}

const grids = new WeakMap<HTMLElement, GridComponents>();

/** The components of a grid element; created on first use, before or after its first render. */
export function gridComponents(gridElement: HTMLElement): GridComponents {
  const known = grids.get(gridElement);
  if (known) return known;
  const allowed = new Set<ComponentKind>();
  const live = new Set<Mounted>();
  /** `kind|name` of components that threw: they are not shown again until something changes. */
  const failed = new Set<string>();
  const said = new Set<string>();
  const gone = new WeakMap<Mounted, () => void>();
  /** Per kind: moves with the switch and with a failure. `all` moves for every kind. */
  const own = new Map<ComponentKind, number>();
  const seen = new Map<ComponentKind, number>();
  for (const kind of COMPONENT_KINDS) {
    own.set(kind, 0);
    seen.set(kind, registered(kind));
  }
  let all = 0;
  const touch = (kind: ComponentKind) => own.set(kind, (own.get(kind) as number) + 1);
  /** Forget what failed and what was said about one kind: a new decision was made about it. */
  const forget = (kind: ComponentKind) => {
    for (const key of failed) if (key.startsWith(`${kind}|`)) failed.delete(key);
    for (const key of said) if (key.includes(`|${kind}|`)) said.delete(key);
  };

  const say = (key: string, message: string) => {
    if (said.has(key)) return;
    if (said.size > 500) said.clear();
    said.add(key);
    // Not the de-duplicating `warn`: once per grid, also when another grid said the same.
    console.warn(`[ae-grid] ${message}`);
  };

  const fresh = (kind: ComponentKind) => {
    if (seen.get(kind) !== registered(kind)) {
      // Something of the kind was registered again: a component that threw gets another chance.
      seen.set(kind, registered(kind));
      forget(kind);
    }
  };

  const fail = (kind: ComponentKind, name: string, step: string, error: unknown) => {
    failed.add(`${kind}|${name}`);
    // The places look again: the built-in content takes over wherever the name was shown.
    touch(kind);
    let text: string;
    try {
      text = String(error).slice(0, 300);
    } catch {
      text = 'an error';
    }
    say(
      `threw|${kind}|${name}`,
      `${NAMES[kind].noun} "${name}" threw in ${step}() and the built-in one is used: ${text}`,
    );
  };

  const api: GridComponents = {
    onChange: null,
    editor: null,

    allowed: (kind) => allowed.has(kind),

    allow(kind, on) {
      if (allowed.has(kind) === on) return;
      if (on) allowed.add(kind);
      else allowed.delete(kind);
      touch(kind);
      // A new decision: what failed or was said before is forgotten for this kind.
      forget(kind);
      if (!on) api.destroyAll(kind);
      api.onChange?.();
    },

    versionOf(...kinds) {
      let sum = all;
      for (const kind of kinds) sum += (own.get(kind) as number) * 1_000_003 + registered(kind);
      return sum;
    },

    available(kind, name, where) {
      fresh(kind);
      const names = NAMES[kind];
      if (!allowed.has(kind)) {
        say(
          `off|${kind}|${name}`,
          `${where} names the ${names.noun} "${name}", but ${names.allow} is off: the built-in one is used`,
        );
        return false;
      }
      if (!(registries.get(kind) as Map<string, ComponentDefinition>).has(name)) {
        say(
          `none|${kind}|${name}`,
          `${where} names the ${names.noun} "${name}", which is not registered (${names.register}): the built-in one is used`,
        );
        return false;
      }
      return !failed.has(`${kind}|${name}`);
    },

    bump() {
      all += 1_000_000_007;
    },

    mount(kind, name, where, element, build, onFail) {
      if (!api.available(kind, name, where)) return null;
      const context: Record<string, unknown> = {};
      const definition = (registries.get(kind) as Map<string, ComponentDefinition>).get(
        name,
      ) as ComponentDefinition;
      let alive = true;
      let busy = true;
      let state: unknown;
      const broke = (step: string, error: unknown) => {
        fail(kind, name, step, error);
        mounted.destroy();
        onFail?.();
      };
      const mounted: Mounted = {
        kind,
        name,
        element,
        context,
        get alive() {
          return alive;
        },
        get current() {
          return (
            alive &&
            (registries.get(kind) as Map<string, ComponentDefinition>).get(name) === definition
          );
        },
        update() {
          if (!alive) return false;
          if (typeof definition.update !== 'function') return true;
          busy = true;
          try {
            definition.update(context, state);
          } catch (error) {
            busy = false;
            broke('update', error);
            return false;
          }
          busy = false;
          return true;
        },
        has: (hook) => typeof definition[hook] === 'function',
        call(hook, ...args) {
          const fn = definition[hook];
          if (!alive || typeof fn !== 'function') return { ok: false, value: undefined };
          busy = true;
          try {
            const value: unknown = (fn as (...all: unknown[]) => unknown).call(
              definition,
              context,
              state,
              ...args,
            );
            busy = false;
            return { ok: true, value };
          } catch (error) {
            busy = false;
            broke(hook, error);
            return { ok: false, value: undefined };
          }
        },
        destroy() {
          if (!alive) return;
          alive = false;
          live.delete(mounted);
          if (typeof definition.destroy !== 'function') return;
          try {
            definition.destroy(context, state);
          } catch (error) {
            fail(kind, name, 'destroy', error);
          }
        },
        action(run) {
          return (...args) => {
            if (alive && !busy) run(...args);
          };
        },
      };
      Object.assign(context, build(mounted.action));
      context.element = element;
      context.grid = gridElement;
      try {
        state = definition.create(context);
      } catch (error) {
        alive = false;
        fail(kind, name, 'create', error);
        return null;
      }
      busy = false;
      live.add(mounted);
      if (onFail) gone.set(mounted, onFail);
      return mounted;
    },

    destroyAll(kind) {
      for (const mounted of live) {
        if (kind !== undefined && mounted.kind !== kind) continue;
        mounted.destroy();
        gone.get(mounted)?.();
      }
    },

    get liveCount() {
      return live.size;
    },
  };
  grids.set(gridElement, api);
  return api;
}

// ---------------------------------------------------------------- helpers for the places

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]';

/** The elements inside a component that can take focus, in document order (at most 100). */
export function focusables(element: HTMLElement): HTMLElement[] {
  const out: HTMLElement[] = [];
  for (const el of element.querySelectorAll<HTMLElement>(FOCUSABLE)) {
    if (el.hidden || el.getAttribute('aria-hidden') === 'true') continue;
    out.push(el);
    if (out.length >= 100) break;
  }
  return out;
}

/**
 * Take what a component put into a place that is one stop of the keyboard order (a header cell,
 * a menu item) out of the Tab order. A press still reaches it.
 */
export function untab(element: HTMLElement): void {
  for (const el of focusables(element)) if (el.tabIndex !== -1) el.tabIndex = -1;
}

/** Master/detail: a nested grid the grid builds runs the kinds of component its outer grid runs. */
export function inheritComponents(outer: HTMLElement, nested: HTMLElement): void {
  const from = grids.get(outer);
  if (!from) return;
  for (const kind of COMPONENT_KINDS) {
    if (from.allowed(kind)) gridComponents(nested).allow(kind, true);
  }
}
