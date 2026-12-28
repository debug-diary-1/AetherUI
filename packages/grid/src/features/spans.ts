// Feature entry: cell spanning: merged and wide cells; no keys, its paint hook settles the cells first
import { registerLayer } from '../internal/layers.js';
import { spansLayer } from '../internal/spans.js';
import { registerStyles } from '../internal/style-registry.js';
import { noteMarksStyles } from '../styles/note-marks.js';

registerLayer('spans', spansLayer);
registerStyles(noteMarksStyles);
