// Feature entry: fill handle, batch editing marks, richer editors, cell renderers
import { registerLayer } from '../internal/layers.js';
import { sheetLayer } from '../internal/sheet.js';
import { registerStyles } from '../internal/style-registry.js';
import { fillStyles } from '../styles/fill.js';

registerLayer('sheet', sheetLayer);
registerStyles(fillStyles);
