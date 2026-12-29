// Feature entry: fill handle, batch editing marks, richer editors, cell renderers
import { registerLayer } from '../internal/layers.js';
import { registerMessages } from '../internal/messages.js';
import { sheetLayer } from '../internal/sheet.js';
import { registerStyles } from '../internal/style-registry.js';
import { sheetMessages } from '../messages/sheet.js';
import { fillStyles } from '../styles/fill.js';
import { noteMarksStyles } from '../styles/note-marks.js';
import { rangeMarksStyles } from '../styles/range-marks.js';

registerLayer('sheet', sheetLayer);
registerMessages(sheetMessages);
registerStyles(fillStyles);
registerStyles(noteMarksStyles);
registerStyles(rangeMarksStyles);
