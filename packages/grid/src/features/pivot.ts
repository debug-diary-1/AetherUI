// Feature entry: pivot mode: generated columns and rows, and the header groups above them
// A pivot shows its row fields as groups and its column fields as header groups.
import './column-groups.js';
import './grouping.js';
import { pivotLayer } from '../internal/pivot.js';
import { registerLayer } from '../internal/layers.js';

registerLayer('pivot', pivotLayer);
