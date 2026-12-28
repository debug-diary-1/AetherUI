// Feature entry: charts of the rows or the pivot, beside or under the rows; drawn by a module loaded on demand
import { chartsLayer } from '../internal/charts.js';
import { registerLayer } from '../internal/layers.js';
import { registerStyles } from '../internal/style-registry.js';
import { rangeMarksStyles } from '../styles/range-marks.js';

registerLayer('charts', chartsLayer);
registerStyles(rangeMarksStyles);
