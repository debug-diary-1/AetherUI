// Feature entry: header menus, filter UI, column reorder/hide/pin, column chooser
import { columnMenuLayer } from '../internal/column-menu.js';
import { registerLayer } from '../internal/layers.js';

registerLayer('column-menu', columnMenuLayer);
