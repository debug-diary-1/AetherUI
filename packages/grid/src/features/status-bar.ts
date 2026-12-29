// Feature entry: the status bar: it claims nothing and reads what the others left
import { registerLayer } from '../internal/layers.js';
import { registerMessages } from '../internal/messages.js';
import { statusBarLayer } from '../internal/status-bar.js';
import { registerStyles } from '../internal/style-registry.js';
import { statusBarMessages } from '../messages/status-bar.js';
import { chromeStyles } from '../styles/chrome.js';
import { popupStyles } from '../styles/popup.js';
import { statusBarStyles } from '../styles/status-bar.js';
import { statusFrameStyles } from '../styles/status-frame.js';

registerLayer('status-bar', statusBarLayer);
registerMessages(statusBarMessages);
registerStyles(chromeStyles);
registerStyles(popupStyles);
registerStyles(statusBarStyles);
registerStyles(statusFrameStyles);
