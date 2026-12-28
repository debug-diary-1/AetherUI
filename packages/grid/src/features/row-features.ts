// Feature entry: row drag handles and row moves, conditional formatting, cell tooltips
import { registerLayer } from '../internal/layers.js';
import { rowFeaturesLayer } from '../internal/row-features.js';
import { registerStyles } from '../internal/style-registry.js';
import { menuStyles } from '../styles/menu.js';
import { noteMarksStyles } from '../styles/note-marks.js';
import { popupStyles } from '../styles/popup.js';
import { rowDragHandleStyles } from '../styles/row-drag-handle.js';
import { rowDragStyles } from '../styles/row-drag.js';

registerLayer('row-features', rowFeaturesLayer);
registerStyles(menuStyles);
registerStyles(noteMarksStyles);
registerStyles(popupStyles);
registerStyles(rowDragStyles);
registerStyles(rowDragHandleStyles);
