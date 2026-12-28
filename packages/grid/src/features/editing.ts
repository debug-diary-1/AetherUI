// Feature entry: cell editors, edits, undo and redo
import { editingLayer } from '../internal/editing.js';
import { registerLayer } from '../internal/layers.js';
import { registerMessages } from '../internal/messages.js';
import { registerStyles } from '../internal/style-registry.js';
import { editingMessages } from '../messages/editing.js';
import { filtersMessages } from '../messages/filters.js';
import { customSlotsStyles } from '../styles/custom-slots.js';
import { editorsStyles } from '../styles/editors.js';
import { popupControlsStyles } from '../styles/popup-controls.js';
import { popupInputStyles } from '../styles/popup-input.js';
import { popupStyles } from '../styles/popup.js';

registerLayer('editing', editingLayer);
registerMessages(editingMessages);
registerMessages(filtersMessages);
registerStyles(customSlotsStyles);
registerStyles(editorsStyles);
registerStyles(popupStyles);
registerStyles(popupControlsStyles);
registerStyles(popupInputStyles);
