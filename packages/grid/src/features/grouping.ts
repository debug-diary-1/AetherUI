// Feature entry: row groups, aggregates, grand total, tree data
import { groupingLayer } from '../internal/grouping.js';
import { registerLayer } from '../internal/layers.js';
import { registerStyles } from '../internal/style-registry.js';
import { groupPinsStyles } from '../styles/group-pins.js';
import { groupRowsStyles } from '../styles/group-rows.js';

registerLayer('grouping', groupingLayer);
registerStyles(groupPinsStyles);
registerStyles(groupRowsStyles);
