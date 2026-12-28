// Feature entry: row drag handles and row moves, conditional formatting, cell tooltips
import { rowFeaturesLayer } from '../internal/row-features.js';
import { registerLayer } from '../internal/layers.js';

registerLayer('row-features', rowFeaturesLayer);
