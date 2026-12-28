// Feature entry: the status bar: it claims nothing and reads what the others left
import { statusBarLayer } from '../internal/status-bar.js';
import { registerLayer } from '../internal/layers.js';

registerLayer('status-bar', statusBarLayer);
