// Feature entry: pages of local rows or of a server, the pager (Alt+PageDown/PageUp); see INTERNALS "Pagination"
import { registerLayer } from '../internal/layers.js';
import { registerMessages } from '../internal/messages.js';
import { paginationLayer } from '../internal/pagination.js';
import { registerStyles } from '../internal/style-registry.js';
import { pagerMessages } from '../messages/pager.js';
import { chromeStyles } from '../styles/chrome.js';
import { pagerStyles } from '../styles/pager.js';
import { popupInputStyles } from '../styles/popup-input.js';
import { popupStyles } from '../styles/popup.js';

registerLayer('pagination', paginationLayer);
registerMessages(pagerMessages);
registerStyles(chromeStyles);
registerStyles(pagerStyles);
registerStyles(popupStyles);
registerStyles(popupInputStyles);
