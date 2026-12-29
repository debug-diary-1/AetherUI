import type { CSSResult, ReactiveController, ReactiveControllerHost } from 'lit';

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
  controller?: (host: ReactiveControllerHost & HTMLElement) => ReactiveController;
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
