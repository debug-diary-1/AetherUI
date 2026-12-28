// Feature entry: page-registered components: header content, status items, overlays
import { componentsLayer } from '../internal/components-layer.js';
import { registerLayer } from '../internal/layers.js';
import { registerStyles } from '../internal/style-registry.js';
import { componentsStyles } from '../styles/components.js';
import { popupStyles } from '../styles/popup.js';
import { statusFrameStyles } from '../styles/status-frame.js';

registerLayer('components', componentsLayer);
registerStyles(componentsStyles);
registerStyles(popupStyles);
registerStyles(statusFrameStyles);
