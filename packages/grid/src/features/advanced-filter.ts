// Feature entry: advanced filter (builder, bar) and the row filter by id
import { advancedFilterLayer } from '../internal/advanced-filter.js';
import { registerLayer } from '../internal/layers.js';
import { registerMessages } from '../internal/messages.js';
import { registerStyles } from '../internal/style-registry.js';
import { advancedFilterMessages } from '../messages/advanced-filter.js';
import { filtersMessages } from '../messages/filters.js';
import { advancedFilterStyles } from '../styles/advanced-filter.js';
import { chromeStyles } from '../styles/chrome.js';
import { popupControlsStyles } from '../styles/popup-controls.js';
import { popupInputStyles } from '../styles/popup-input.js';
import { popupStyles } from '../styles/popup.js';

registerLayer('advanced-filter', advancedFilterLayer);
registerMessages(advancedFilterMessages);
registerMessages(filtersMessages);
registerStyles(advancedFilterStyles);
registerStyles(chromeStyles);
registerStyles(popupStyles);
registerStyles(popupControlsStyles);
registerStyles(popupInputStyles);
