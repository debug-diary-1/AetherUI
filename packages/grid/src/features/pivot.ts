// Feature entry: pivot mode: generated columns and rows, and the header groups above them
// A pivot shows its row fields as groups and its column fields as header groups.
import './column-groups.js';
import './grouping.js';
import { registerLayer } from '../internal/layers.js';
import { registerMessages } from '../internal/messages.js';
import { registerPipelinePart } from '../internal/pipeline-core.js';
import { pivotPart } from '../internal/pipeline-pivot.js';
import { pivotLayer } from '../internal/pivot.js';
import { pivotMessages } from '../messages/pivot.js';

registerLayer('pivot', pivotLayer);
registerPipelinePart('pivot', pivotPart);
registerMessages(pivotMessages);
