// Feature entry: long-press cell ranges and range handles for touch
import { touchLayer } from '../internal/touch.js';
import { registerLayer } from '../internal/layers.js';

registerLayer('touch', touchLayer);
