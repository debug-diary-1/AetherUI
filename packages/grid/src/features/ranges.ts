// Feature entry: cell ranges, clipboard, CSV/XLSX export
import { rangesLayer } from '../internal/ranges.js';
import { registerLayer } from '../internal/layers.js';

registerLayer('ranges', rangesLayer);
