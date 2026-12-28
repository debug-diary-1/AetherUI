// Feature entry: every header row above the column headers: column groups, pivot keys
import { columnGroupsLayer } from '../internal/column-groups.js';
import { registerLayer } from '../internal/layers.js';

registerLayer('column-groups', columnGroupsLayer);
