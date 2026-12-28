// Feature entry: pinned rows: bands above and below the scrolling rows
import { registerLayer } from '../internal/layers.js';
import { pinnedRowsLayer } from '../internal/pinned-rows.js';
import { registerStyles } from '../internal/style-registry.js';
import { pinnedRowsStyles } from '../styles/pinned-rows.js';

registerLayer('pinnedRows', pinnedRowsLayer);
registerStyles(pinnedRowsStyles);
