// Feature entry: the visible busy indicator while the pipeline works
import { busyLayer } from '../internal/busy.js';
import { registerLayer } from '../internal/layers.js';
import { registerStyles } from '../internal/style-registry.js';
import { busyStyles } from '../styles/busy.js';

registerLayer('busy', busyLayer);
registerStyles(busyStyles);
