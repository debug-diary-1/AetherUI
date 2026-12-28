// Feature entry: charts of the rows or the pivot, beside or under the rows; drawn by a module loaded on demand
import { chartsLayer } from '../internal/charts.js';
import { registerLayer } from '../internal/layers.js';

registerLayer('charts', chartsLayer);
