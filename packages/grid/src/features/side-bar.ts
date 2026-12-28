// Feature entry: side bar with the Columns and Filters tool panels
import { registerLayer } from '../internal/layers.js';
import { sideBarLayer } from '../internal/side-bar.js';
import { registerStyles } from '../internal/style-registry.js';
import { chromeStyles } from '../styles/chrome.js';
import { customSlotsStyles } from '../styles/custom-slots.js';
import { popupControlsStyles } from '../styles/popup-controls.js';
import { popupInputStyles } from '../styles/popup-input.js';
import { popupStyles } from '../styles/popup.js';
import { sideBarStyles } from '../styles/side-bar.js';

registerLayer('side-bar', sideBarLayer);
registerStyles(chromeStyles);
registerStyles(customSlotsStyles);
registerStyles(popupStyles);
registerStyles(popupControlsStyles);
registerStyles(popupInputStyles);
registerStyles(sideBarStyles);
