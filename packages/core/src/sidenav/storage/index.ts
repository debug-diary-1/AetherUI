import { registerSidenavFeature } from '../features';
import { SidenavStorage } from './storage';

/**
 * `import '@aetherui-kit/core/sidenav/storage'` lets `<ae-sidenav storage-key="…">` keep
 * `collapsed` and `expandedIds` in `localStorage`.
 */
registerSidenavFeature({ name: 'storage', controller: (host) => new SidenavStorage(host) });

export { SidenavStorage };
