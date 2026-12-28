// Feature entry: cell spanning: merged and wide cells; no keys, its paint hook settles the cells first
import { spansLayer } from '../internal/spans.js';
import { registerLayer } from '../internal/layers.js';

registerLayer('spans', spansLayer);
