// Feature entry: pinned rows: bands above and below the scrolling rows
import { pinnedRowsLayer } from '../internal/pinned-rows.js';
import { registerLayer } from '../internal/layers.js';

registerLayer('pinnedRows', pinnedRowsLayer);
