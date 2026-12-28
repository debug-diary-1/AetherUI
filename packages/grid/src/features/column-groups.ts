// Feature entry: every header row above the column headers: column groups, pivot keys
import { columnGroupsLayer } from '../internal/column-groups.js';
import { registerLayer } from '../internal/layers.js';
import { registerStyles } from '../internal/style-registry.js';
import { headerGroupsStyles } from '../styles/header-groups.js';

registerLayer('column-groups', columnGroupsLayer);
registerStyles(headerGroupsStyles);
