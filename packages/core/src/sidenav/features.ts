import type { CSSResult, ReactiveController, ReactiveControllerHost } from 'lit';
import type { SidenavItem } from './item';

/** What a feature may read from the menu it belongs to, and ask of it. */
export interface SidenavHost extends ReactiveControllerHost, HTMLElement {
  /** Icons only, beside the page. */
  readonly compact: boolean;
  /** Over the page, on a narrow window. */
  readonly overlay: boolean;
  submenu: 'inline' | 'flyout' | 'auto';
  flyoutThreshold: number;
  hoverOpenDelay: number;
  hoverCloseDelay: number;
  noHover: boolean;
  expandOnHover: boolean;
  /** Whether the names are shown over the page for now, because the pointer or the focus is in the menu. */
  peeking: boolean;
  collapsed: boolean;
  current: string;
  match: 'none' | 'exact' | 'prefix';
  storageKey: string;
  /** The entries of the first level, as the menu read them. */
  readonly menu: SidenavItem[];
  /** For an entry, the ids above it, from the first level down. */
  pathOf(id: string): string[];
  readonly renderRoot: HTMLElement | DocumentFragment;
  /** The entry with this id, as the menu read it. */
  itemOf(id: string | undefined): SidenavItem | undefined;
  /** How deep the entry is; 1 for the first level. */
  levelOf(id: string): number;
  /** The link or button of the entry in the menu itself. */
  rowOf(id: string): HTMLElement | undefined;
  /** Arrow keys, Home, End and letters among the items inside an element. Whether it acted. */
  navigate(event: KeyboardEvent, within: Element): boolean;
  expandedIds: string[];
  /** List entries for these items, drawn as the menu draws its own. */
  renderItems(items: SidenavItem[], level: number): unknown;
}

/** One feature at work in one menu. */
export interface SidenavPart extends ReactiveController {
  /** Whether it shows the children of this item itself, in place of the list below the item. */
  takes?(item: SidenavItem): boolean;
  /** The id of what shows the children of this item now, if anything does. */
  shown?(item: SidenavItem): string | undefined;
  /** The item was used: with a click, or with the keyboard. */
  open?(item: SidenavItem, from: 'pointer' | 'keys'): void;
  /** What it adds beside the menu. */
  render?(): unknown;
  /** The page asked the menu to look again at where it is (`refreshCurrent()`). */
  refresh?(): void;
}

/**
 * An optional part of the side menu (flyouts, hover behavior, routing). Its entry point under
 * `sidenav/` registers it, so a page that does not import the entry ships none of its code,
 * styles or texts. The base element imports no feature.
 */
export interface SidenavFeature {
  /** Unique; `AeSidenav.features` lists it. */
  name: string;
  /** Rules for what the feature renders, adopted after the base rules. */
  styles?: CSSResult;
  /** State and listeners for one element. */
  controller?: (host: SidenavHost) => SidenavPart;
}

const features = new Map<string, SidenavFeature>();
const listeners = new Set<(feature: SidenavFeature) => void>();

/** Registering a name twice keeps the first, so importing an entry twice is harmless. */
export function registerSidenavFeature(feature: SidenavFeature): void {
  if (features.has(feature.name)) return;
  features.set(feature.name, feature);
  for (const tell of listeners) tell(feature);
}

export function sidenavFeatures(): SidenavFeature[] {
  return [...features.values()];
}

/** Tells an element of features registered after it was created. Returns how to stop. */
export function onSidenavFeature(tell: (feature: SidenavFeature) => void): () => void {
  listeners.add(tell);
  return () => listeners.delete(tell);
}
