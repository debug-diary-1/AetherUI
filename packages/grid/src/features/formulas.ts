// Feature entry: calculated columns: the source wrapper, the plan, error descriptions
import { formulasLayer } from '../internal/formulas.js';
import { registerLayer } from '../internal/layers.js';
import { registerStyles } from '../internal/style-registry.js';
import { noteMarksStyles } from '../styles/note-marks.js';

registerLayer('formulas', formulasLayer);
registerStyles(noteMarksStyles);
