// Feature entry: server-side rows: block requests, placeholders, error rows with retry
import { registerLayer } from '../internal/layers.js';
import { registerMessages } from '../internal/messages.js';
import { remoteLayer } from '../internal/remote.js';
import { registerStyles } from '../internal/style-registry.js';
import { aggregatesMessages } from '../messages/aggregates.js';
import { groupsMessages } from '../messages/groups.js';
import { pagerMessages } from '../messages/pager.js';
import { remoteMessages } from '../messages/remote.js';
import { chromeStyles } from '../styles/chrome.js';
import { groupRowsStyles } from '../styles/group-rows.js';
import { pagerStyles } from '../styles/pager.js';
import { popupInputStyles } from '../styles/popup-input.js';
import { popupStyles } from '../styles/popup.js';
import { remoteStyles } from '../styles/remote.js';

registerLayer('remote', remoteLayer);
registerMessages(aggregatesMessages);
registerMessages(groupsMessages);
registerMessages(pagerMessages);
registerMessages(remoteMessages);
registerStyles(chromeStyles);
registerStyles(groupRowsStyles);
registerStyles(pagerStyles);
registerStyles(popupStyles);
registerStyles(popupInputStyles);
registerStyles(remoteStyles);
