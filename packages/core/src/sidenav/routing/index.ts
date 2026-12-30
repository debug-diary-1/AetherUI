import { registerSidenavFeature } from '../features';
import { SidenavRouting } from './routing';

/**
 * `import '@aetherui-kit/core/sidenav/routing'` lets `<ae-sidenav match="exact | prefix">` find
 * the open item from the address of the page.
 */
registerSidenavFeature({ name: 'routing', controller: (host) => new SidenavRouting(host) });

export { SidenavRouting };
