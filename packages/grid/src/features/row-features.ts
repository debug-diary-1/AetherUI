// Feature entry: row drag handles and row moves, conditional formatting, cell tooltips
import { registerLayer } from '../internal/layers.js';
import { registerMessages } from '../internal/messages.js';
import { rowFeaturesLayer } from '../internal/row-features.js';
import { registerStyles } from '../internal/style-registry.js';
import { rowDragMessages } from '../messages/row-drag.js';
import { rowFeaturesMessages } from '../messages/row-features.js';
import { menuStyles } from '../styles/menu.js';
import { noteMarksStyles } from '../styles/note-marks.js';
import { popupStyles } from '../styles/popup.js';
import { rowDragHandleStyles } from '../styles/row-drag-handle.js';
import { rowDragStyles } from '../styles/row-drag.js';

registerLayer('row-features', rowFeaturesLayer);
registerMessages(rowDragMessages);
registerMessages(rowFeaturesMessages);
registerStyles(menuStyles);
registerStyles(noteMarksStyles);
registerStyles(popupStyles);
registerStyles(rowDragStyles);
registerStyles(rowDragHandleStyles);
