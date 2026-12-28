// Feature entry: long-press cell ranges and range handles for touch
import { registerLayer } from '../internal/layers.js';
import { registerStyles } from '../internal/style-registry.js';
import { touchLayer } from '../internal/touch.js';
import { rangeMarksStyles } from '../styles/range-marks.js';
import { touchStyles } from '../styles/touch.js';

registerLayer('touch', touchLayer);
registerStyles(rangeMarksStyles);
registerStyles(touchStyles);
