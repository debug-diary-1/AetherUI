// Feature entry: header menus, filter UI, column reorder/hide/pin, column chooser
import { columnMenuLayer } from '../internal/column-menu.js';
import { registerLayer } from '../internal/layers.js';
import { registerStyles } from '../internal/style-registry.js';
import { columnMenuStyles } from '../styles/column-menu.js';
import { customSlotsStyles } from '../styles/custom-slots.js';
import { menuStyles } from '../styles/menu.js';
import { noteMarksStyles } from '../styles/note-marks.js';
import { popupControlsStyles } from '../styles/popup-controls.js';
import { popupInputStyles } from '../styles/popup-input.js';
import { popupStyles } from '../styles/popup.js';

registerLayer('column-menu', columnMenuLayer);
registerStyles(columnMenuStyles);
registerStyles(customSlotsStyles);
registerStyles(menuStyles);
registerStyles(noteMarksStyles);
registerStyles(popupStyles);
registerStyles(popupControlsStyles);
registerStyles(popupInputStyles);
