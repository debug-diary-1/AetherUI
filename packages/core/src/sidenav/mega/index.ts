import '../flyout/index';
import { registerSidenavFeature } from '../features';
import { SidenavMega } from './mega';
import { megaStyles } from './styles';

/**
 * `import '@aetherui-kit/core/sidenav/mega'` lets `<ae-sidenav>` show the children of an item
 * with `display: 'mega'` in a wide panel with columns. It brings the flyout with it.
 */
registerSidenavFeature({
  name: 'mega',
  styles: megaStyles,
  controller: (host) => new SidenavMega(host),
});

export { SidenavMega };
