// Feature entry: row groups, aggregates, grand total, tree data
import { groupingLayer } from '../internal/grouping.js';
import { registerLayer } from '../internal/layers.js';
import { registerMessages } from '../internal/messages.js';
import { registerStyles } from '../internal/style-registry.js';
import { aggregatesMessages } from '../messages/aggregates.js';
import { groupsMessages } from '../messages/groups.js';
import { groupPinsStyles } from '../styles/group-pins.js';
import { groupRowsStyles } from '../styles/group-rows.js';

registerLayer('grouping', groupingLayer);
registerMessages(aggregatesMessages);
registerMessages(groupsMessages);
registerStyles(groupPinsStyles);
registerStyles(groupRowsStyles);
