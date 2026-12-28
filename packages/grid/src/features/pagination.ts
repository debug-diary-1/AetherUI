// Feature entry: pages of local rows or of a server, the pager (Alt+PageDown/PageUp); see INTERNALS "Pagination"
import { paginationLayer } from '../internal/pagination.js';
import { registerLayer } from '../internal/layers.js';

registerLayer('pagination', paginationLayer);
