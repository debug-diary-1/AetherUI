// Feature entry: the visible busy indicator while the pipeline works
import { busyLayer } from '../internal/busy.js';
import { registerLayer } from '../internal/layers.js';

registerLayer('busy', busyLayer);
