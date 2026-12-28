// Feature entry: cell editors, edits, undo and redo
import { editingLayer } from '../internal/editing.js';
import { registerLayer } from '../internal/layers.js';

registerLayer('editing', editingLayer);
