// Feature entry: charts of the rows or the pivot, beside or under the rows; drawn by a module loaded on demand
import { chartsLayer } from '../internal/charts.js';
import { registerLayer } from '../internal/layers.js';
import { registerMessages } from '../internal/messages.js';
import { registerStyles } from '../internal/style-registry.js';
import { aggregatesMessages } from '../messages/aggregates.js';
import { chartMenuMessages } from '../messages/chart-menu.js';
import { chartsMessages } from '../messages/charts.js';
import { chromeStyles } from '../styles/chrome.js';
import { rangeMarksStyles } from '../styles/range-marks.js';

registerLayer('charts', chartsLayer);
registerMessages(aggregatesMessages);
registerMessages(chartMenuMessages);
registerMessages(chartsMessages);
registerStyles(chromeStyles);
registerStyles(rangeMarksStyles);
