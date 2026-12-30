import { registerSidenavFeature } from '../features';
import { SidenavFlyout } from './flyout';
import { flyoutStyles } from './styles';

/**
 * `import '@aetherui-kit/core/sidenav/flyout'` lets `<ae-sidenav>` show the children of an item
 * in a panel beside it.
 */
registerSidenavFeature({
  name: 'flyout',
  styles: flyoutStyles,
  controller: (host) => new SidenavFlyout(host),
});

export { SidenavFlyout };
