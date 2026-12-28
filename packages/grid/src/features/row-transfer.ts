// Feature entry: rows dragged or sent to another grid or element; see INTERNALS "Rows between grids"
import { registerLayer } from '../internal/layers.js';
import { registerMessages } from '../internal/messages.js';
import { rowTransferLayer } from '../internal/row-transfer.js';
import { registerStyles } from '../internal/style-registry.js';
import { rowDragMessages } from '../messages/row-drag.js';
import { menuStyles } from '../styles/menu.js';
import { popupStyles } from '../styles/popup.js';
import { rowDragStyles } from '../styles/row-drag.js';

registerLayer('row-transfer', rowTransferLayer);
registerMessages(rowDragMessages);
registerStyles(menuStyles);
registerStyles(popupStyles);
registerStyles(rowDragStyles);
