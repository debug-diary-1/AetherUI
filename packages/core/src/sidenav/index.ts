import { AeSidenav } from './ae-sidenav';
export { AeSidenav };
export type { SidenavIcon, SidenavImageIcon, SidenavPathIcon } from './icon';
export type { SidenavItem } from './item';

export function defineAeSidenav() {
  if (!customElements.get('ae-sidenav')) {
    customElements.define('ae-sidenav', AeSidenav);
  }
}
