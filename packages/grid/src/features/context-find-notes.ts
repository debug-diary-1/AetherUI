// Feature entry: cell context menu, find in grid, cell notes: before F2 is anyone's
import { contextFindNotesLayer } from '../internal/context-find-notes.js';
import { registerLayer } from '../internal/layers.js';
import { registerStyles } from '../internal/style-registry.js';
import { customSlotsStyles } from '../styles/custom-slots.js';
import { findNotesStyles } from '../styles/find-notes.js';
import { menuStyles } from '../styles/menu.js';
import { popupControlsStyles } from '../styles/popup-controls.js';
import { popupInputStyles } from '../styles/popup-input.js';

registerLayer('context-find-notes', contextFindNotesLayer);
registerStyles(customSlotsStyles);
registerStyles(findNotesStyles);
registerStyles(menuStyles);
registerStyles(popupControlsStyles);
registerStyles(popupInputStyles);
