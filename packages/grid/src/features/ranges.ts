// Feature entry: cell ranges, clipboard, CSV/XLSX export
import { registerLayer } from '../internal/layers.js';
import { rangesLayer } from '../internal/ranges.js';
import { registerStyles } from '../internal/style-registry.js';
import { rangesStyles } from '../styles/ranges.js';

registerLayer('ranges', rangesLayer);
registerStyles(rangesStyles);
