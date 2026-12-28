import { AeFilePicker } from './ae-file-picker';
export { AeFilePicker };
export type { AeFilePickerRejection, AeFilePickerRejectReason } from './ae-file-picker';

export function defineAeFilePicker() {
  if (!customElements.get('ae-file-picker')) {
    customElements.define('ae-file-picker', AeFilePicker);
  }
}
