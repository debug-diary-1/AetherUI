// Feature entry: master/detail: toggle column, taller rows, nested grid or field list
import { detailLayer } from '../internal/detail.js';
import { registerLayer } from '../internal/layers.js';
import { registerMessages } from '../internal/messages.js';
import { registerStyles } from '../internal/style-registry.js';
import { detailMessages } from '../messages/detail.js';
import { detailStyles } from '../styles/detail.js';

registerLayer('detail', detailLayer);
registerMessages(detailMessages);
registerStyles(detailStyles);
