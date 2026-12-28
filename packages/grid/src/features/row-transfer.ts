// Feature entry: rows dragged or sent to another grid or element; see INTERNALS "Rows between grids"
import { rowTransferLayer } from '../internal/row-transfer.js';
import { registerLayer } from '../internal/layers.js';

registerLayer('row-transfer', rowTransferLayer);
