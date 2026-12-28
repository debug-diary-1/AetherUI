// Feature entry: server-side rows: block requests, placeholders, error rows with retry
import { remoteLayer } from '../internal/remote.js';
import { registerLayer } from '../internal/layers.js';

registerLayer('remote', remoteLayer);
