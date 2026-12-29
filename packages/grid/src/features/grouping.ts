// Feature entry: row groups, aggregates, grand total, tree data
import { groupingLayer } from '../internal/grouping.js';
import { registerLayer } from '../internal/layers.js';
import { registerMessages } from '../internal/messages.js';
import { aggregatePart } from '../internal/pipeline-aggregate.js';
import { registerPipelinePart } from '../internal/pipeline-core.js';
import { groupsPart } from '../internal/pipeline-groups.js';
import { registerStyles } from '../internal/style-registry.js';
import { aggregatesMessages } from '../messages/aggregates.js';
import { groupsMessages } from '../messages/groups.js';
import { groupPinsStyles } from '../styles/group-pins.js';
import { groupRowsStyles } from '../styles/group-rows.js';

registerLayer('grouping', groupingLayer);
registerPipelinePart('aggregate', aggregatePart);
registerPipelinePart('groups', groupsPart);
registerMessages(aggregatesMessages);
registerMessages(groupsMessages);
registerStyles(groupPinsStyles);
registerStyles(groupRowsStyles);
