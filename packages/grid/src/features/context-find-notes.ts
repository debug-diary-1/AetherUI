// Feature entry: cell context menu, find in grid, cell notes: before F2 is anyone's
import { contextFindNotesLayer } from '../internal/context-find-notes.js';
import { registerLayer } from '../internal/layers.js';

registerLayer('context-find-notes', contextFindNotesLayer);
