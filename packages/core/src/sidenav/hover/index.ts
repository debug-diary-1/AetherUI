import { registerSidenavFeature } from '../features';
import { SidenavHover } from './hover';
import { hoverStyles } from './styles';

/**
 * `import '@aetherui-kit/core/sidenav/hover'` gives `<ae-sidenav>` the name of an item beside it
 * while icons only are shown, and `expand-on-hover`.
 */
registerSidenavFeature({
  name: 'hover',
  styles: hoverStyles,
  controller: (host) => new SidenavHover(host),
});

export { SidenavHover };
