// Feature entry: advanced filter (builder, bar) and the row filter by id
import { advancedFilterLayer } from '../internal/advanced-filter.js';
import { registerLayer } from '../internal/layers.js';

registerLayer('advanced-filter', advancedFilterLayer);
