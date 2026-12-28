// Feature entry: the status bar: it claims nothing and reads what the others left
import { registerLayer } from '../internal/layers.js';
import { statusBarLayer } from '../internal/status-bar.js';
import { registerStyles } from '../internal/style-registry.js';
import { chromeStyles } from '../styles/chrome.js';
import { statusBarStyles } from '../styles/status-bar.js';

registerLayer('status-bar', statusBarLayer);
registerStyles(chromeStyles);
registerStyles(statusBarStyles);
