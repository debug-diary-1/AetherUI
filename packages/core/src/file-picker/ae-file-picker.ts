import { LitElement, html, nothing, type PropertyValues } from 'lit';
import { property, query, state } from 'lit/decorators.js';
import { customElement } from '../internal/custom-element';
import { filePickerStyles } from './styles';

/** Why a file was not added. */
export type AeFilePickerRejectReason = 'type' | 'size' | 'count';

/** A file that was offered and not added, with the reason. */
export interface AeFilePickerRejection {
  file: File;
  reason: AeFilePickerRejectReason;
}

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];

/** A size in bytes as short text, such as "1.5 MB". */
function formatSize(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = unit === 0 || value >= 100 ? 0 : 1;
  return `${value.toFixed(digits)} ${UNITS[unit]}`;
}

/** A positive whole limit, or `undefined` when the value sets none. */
function limit(value: number | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : undefined;
}

/**
 * Lets a person choose files by clicking, with the keyboard, or by dropping them, lists the chosen
 * files and lets each be removed. Participates in native form submission via the ElementInternals
 * API: a named, enabled picker submits each chosen file under its name, and a required picker
 * without a file is invalid.
 *
 * Without `multiple` a new choice replaces the current file; with it, new files are added to the
 * list and a file already in the list (same name, size and modification time) is skipped. Files
 * that do not match `accept`, are larger than `maxSize`, or would exceed `maxFiles` are left out and
 * reported in `ae-file-picker-reject`. Resetting the form clears the list.
 *
 * The files stay in the page. Uploading them is the application's job, through the form or with
 * the `files` property.
 *
 * @element ae-file-picker
 *
 * @property {string} name - The name files are submitted under
 * @property {string} label - Label text for the picker
 * @property {string} accept - Comma-separated list of accepted types, as for a native file input: extensions (`.pdf`), MIME types (`image/png`) and wildcards (`image/*`)
 * @property {boolean} multiple - Whether more than one file can be chosen
 * @property {boolean} disabled - Whether the picker is disabled
 * @property {boolean} required - Whether at least one file is required
 * @property {number} maxSize - Largest accepted size of one file, in bytes (no limit when unset or not positive)
 * @property {number} maxFiles - Most files the list can hold with `multiple` (no limit when unset or not positive)
 * @property {string} error - Error message to display
 * @property {string} helpText - Helper text to display below the picker
 * @property {string} ariaLabel - Accessible label for the picker (used when no visible label)
 *
 * @fires {CustomEvent<{files: File[]}>} ae-file-picker-change - Fired when the list of chosen files changes through the person's action
 * @fires {CustomEvent<{rejected: AeFilePickerRejection[]}>} ae-file-picker-reject - Fired when offered files were left out; each entry has the file and the reason (`type`, `size` or `count`)
 *
 * @slot - Prompt shown in the drop zone (default: "Choose a file or drop it here")
 *
 * @csspart base - The component's base wrapper
 * @csspart label - The label element
 * @csspart dropzone - The button that opens the file dialog and takes dropped files
 * @csspart list - The list of chosen files
 * @csspart file - One chosen file
 * @csspart file-name - The name of a chosen file
 * @csspart file-size - The size of a chosen file
 * @csspart remove - The button that removes a chosen file
 * @csspart help-text - The help text element
 * @csspart error-text - The error text element
 *
 * @cssproperty --ae-file-picker-bg - Drop zone background
 * @cssproperty --ae-file-picker-border - Drop zone border
 * @cssproperty --ae-file-picker-border-radius - Corner radius (default: 0.375rem)
 * @cssproperty --ae-file-picker-color - Text color
 * @cssproperty --ae-file-picker-border-hover - Drop zone border color on hover
 * @cssproperty --ae-file-picker-border-focus - Drop zone border color with focus or a file dragged over it
 * @cssproperty --ae-file-picker-focus-ring - Focus ring color
 * @cssproperty --ae-file-picker-bg-dragging - Drop zone background with a file dragged over it
 * @cssproperty --ae-file-picker-border-error - Drop zone border color with an error
 * @cssproperty --ae-file-picker-bg-disabled - Drop zone background when disabled
 * @cssproperty --ae-file-picker-color-disabled - Text color when disabled
 * @cssproperty --ae-file-picker-file-bg - Background of a chosen file
 * @cssproperty --ae-file-picker-file-border-color - Border color of a chosen file
 * @cssproperty --ae-file-picker-file-meta-color - Color of a file's size
 * @cssproperty --ae-file-picker-min-height - Smallest height of the drop zone (default: 5rem)
 * @cssproperty --ae-file-picker-padding - Drop zone padding (default: 1rem)
 *
 * @example
 * ```html
 * <ae-file-picker label="Statement" name="statement" accept=".csv,.pdf" required></ae-file-picker>
 * ```
 *
 * @example
 * ```html
 * <ae-file-picker
 *   label="Photos"
 *   name="photos"
 *   accept="image/*"
 *   multiple
 *   max-files="5"
 *   max-size="5242880"
 *   help-text="Up to 5 images, 5 MB each"
 * ></ae-file-picker>
 * ```
 */
@customElement('ae-file-picker')
export class AeFilePicker extends LitElement {
  static styles = filePickerStyles;
  /** @internal */
  static formAssociated = true;
  static shadowRootOptions = { ...LitElement.shadowRootOptions, delegatesFocus: true };

  @property({ type: String })
  accessor name = '';

  @property({ type: String })
  accessor label = '';

  @property({ type: String })
  accessor accept = '';

  @property({ type: Boolean, reflect: true })
  accessor multiple = false;

  @property({ type: Boolean, reflect: true })
  accessor disabled = false;

  @property({ type: Boolean, reflect: true })
  accessor required = false;

  @property({ type: Number, attribute: 'max-size' })
  accessor maxSize: number | undefined = undefined;

  @property({ type: Number, attribute: 'max-files' })
  accessor maxFiles: number | undefined = undefined;

  @property({ type: String })
  accessor error = '';

  @property({ type: String, attribute: 'help-text' })
  accessor helpText = '';

  @property({ type: String, attribute: 'aria-label' })
  accessor ariaLabel = '';

  @state()
  private accessor _files: File[] = [];

  @state()
  private accessor _dragging = false;

  @state()
  private accessor _formDisabled = false;

  /** Text for the live region: what the last action did. */
  @state()
  private accessor _announcement = '';

  @query('.file-picker-dropzone')
  private accessor _dropzone!: HTMLButtonElement;

  @query('input[type="file"]')
  private accessor _input!: HTMLInputElement;

  private _internals = this.attachInternals();

  /** The chosen files, in the order shown. A copy: change the list with `clear()` and `removeFile()`. */
  get files(): File[] {
    return [...this._files];
  }

  /** Removes every chosen file. Fires no event. */
  clear(): void {
    this._setFiles([]);
  }

  /** Removes the chosen file at `index`. Fires no event. */
  removeFile(index: number): void {
    if (!Number.isInteger(index) || index < 0 || index >= this._files.length) return;
    this._setFiles(this._files.filter((_, position) => position !== index));
  }

  /** Whether the picker satisfies its constraints. */
  checkValidity(): boolean {
    return this._internals.checkValidity();
  }

  /** Checks the constraints and shows the browser's message when they are not met. */
  reportValidity(): boolean {
    return this._internals.reportValidity();
  }

  /** @internal */
  formResetCallback() {
    this.clear();
    this._announcement = '';
  }

  /** @internal */
  formDisabledCallback(disabled: boolean) {
    this._formDisabled = disabled;
  }

  private get _inactive(): boolean {
    return this.disabled || this._formDisabled;
  }

  protected willUpdate(changed: PropertyValues) {
    // A single-file picker never holds more than one file.
    if (changed.has('multiple') && !this.multiple && this._files.length > 1) {
      this._files = this._files.slice(0, 1);
    }
  }

  protected updated(changed: PropertyValues) {
    if (changed.has('_files') || changed.has('name')) this._updateFormValue();
    // `_files` is in the first update's changes, so validity is set from the start.
    if (changed.has('_files') || changed.has('required') || changed.has('multiple')) {
      this._updateValidity();
    }
  }

  /**
   * Replace the files and bring the form value and validity up to date at once, so a listener of
   * the change event, or code right after `clear()` or `removeFile()`, reads the new state from
   * the form. `updated()` does the same again later, for `name`, `required` and `multiple`.
   */
  private _setFiles(files: File[]) {
    this._files = files;
    this._updateFormValue();
    this._updateValidity();
  }

  private _updateFormValue() {
    if (!this.name || this._files.length === 0) {
      this._internals.setFormValue(null);
      return;
    }
    const data = new FormData();
    for (const file of this._files) data.append(this.name, file);
    this._internals.setFormValue(data);
  }

  private _updateValidity() {
    if (this.required && this._files.length === 0) {
      this._internals.setValidity(
        { valueMissing: true },
        this.multiple ? 'Please choose at least one file.' : 'Please choose a file.',
        // Not rendered yet (`clear()` before the first update): no anchor, and null would throw.
        this._dropzone ?? undefined,
      );
    } else {
      this._internals.setValidity({});
    }
  }

  /** Whether `file` matches the `accept` list. An empty list accepts everything. */
  private _accepts(file: File): boolean {
    const tokens = this.accept
      .split(',')
      .map((token) => token.trim().toLowerCase())
      .filter(Boolean);
    if (tokens.length === 0) return true;
    const name = file.name.toLowerCase();
    const type = file.type.toLowerCase();
    return tokens.some((token) => {
      if (token.startsWith('.')) return name.endsWith(token);
      if (token.endsWith('/*')) return type.startsWith(token.slice(0, -1));
      return type === token;
    });
  }

  /** Adds the files a person offered, leaving out the ones the constraints refuse. */
  private _offer(offered: File[]) {
    if (this._inactive || offered.length === 0) return;

    const maxSize = limit(this.maxSize);
    const maxFiles = this.multiple ? limit(this.maxFiles) : 1;
    const rejected: AeFilePickerRejection[] = [];
    const key = (file: File) => `${file.name}\n${file.size}\n${file.lastModified}`;
    const kept = this.multiple ? [...this._files] : [];
    const known = new Set(kept.map(key));
    let added = 0;

    for (const file of offered) {
      if (!this._accepts(file)) rejected.push({ file, reason: 'type' });
      else if (maxSize !== undefined && file.size > maxSize)
        rejected.push({ file, reason: 'size' });
      else if (known.has(key(file))) continue;
      else if (maxFiles !== undefined && kept.length >= maxFiles) {
        rejected.push({ file, reason: 'count' });
      } else {
        kept.push(file);
        known.add(key(file));
        added += 1;
      }
    }

    if (added > 0) {
      this._setFiles(kept);
      this._emitChange();
    }
    if (rejected.length > 0) {
      this.dispatchEvent(
        new CustomEvent('ae-file-picker-reject', {
          detail: { rejected },
          bubbles: true,
          composed: true,
        }),
      );
    }
    this._announce(added, rejected);
  }

  private _announce(added: number, rejected: AeFilePickerRejection[]) {
    const parts: string[] = [];
    if (added > 0) parts.push(added === 1 ? '1 file added.' : `${added} files added.`);
    const reasons: Record<AeFilePickerRejectReason, string> = {
      type: 'type not accepted',
      size: 'too large',
      count: 'too many files',
    };
    for (const { file, reason } of rejected.slice(0, 5)) {
      parts.push(`${file.name} not added: ${reasons[reason]}.`);
    }
    if (rejected.length > 5) parts.push(`${rejected.length - 5} more not added.`);
    this._announcement = parts.join(' ');
  }

  private _emitChange() {
    this.dispatchEvent(
      new CustomEvent('ae-file-picker-change', {
        detail: { files: this.files },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private _handleBrowse() {
    if (!this._inactive) this._input.click();
  }

  private _handleInputChange() {
    const offered = Array.from(this._input.files ?? []);
    // Cleared so that choosing the same file again reports a change.
    this._input.value = '';
    this._offer(offered);
  }

  private _handleDragOver(event: DragEvent) {
    if (this._inactive || !event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    this._dragging = true;
  }

  private _handleDragLeave() {
    this._dragging = false;
  }

  private _handleDrop(event: DragEvent) {
    this._dragging = false;
    if (this._inactive || !event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    this._offer(Array.from(event.dataTransfer.files));
  }

  private async _handleRemove(index: number) {
    if (this._inactive) return;
    const name = this._files[index]?.name ?? '';
    this.removeFile(index);
    this._announcement = `${name} removed.`;
    this._emitChange();
    // Focus stays in the list: on the file that took this place, else the last one, else the drop zone.
    await this.updateComplete;
    const buttons = this.shadowRoot!.querySelectorAll<HTMLButtonElement>('.file-picker-remove');
    (buttons[Math.min(index, buttons.length - 1)] ?? this._dropzone).focus();
  }

  render() {
    const inactive = this._inactive;
    const prompt = this.multiple
      ? 'Choose files or drop them here'
      : 'Choose a file or drop it here';
    const describedBy =
      [this.error ? 'error' : '', this.helpText ? 'help' : '', this.required ? 'required' : '']
        .filter(Boolean)
        .join(' ') || nothing;

    return html`
      <div part="base" class="file-picker-base">
        ${
          this.label
            ? html`
                <span part="label" id="label" class="file-picker-label">
                  ${this.label}${
                    this.required
                      ? html`<span class="required-indicator" aria-hidden="true">*</span>`
                      : ''
                  }
                </span>
              `
            : ''
        }

        <button
          part="dropzone"
          type="button"
          class="file-picker-dropzone ${this._dragging ? 'dragging' : ''} ${this.error ? 'error' : ''}"
          ?disabled=${inactive}
          aria-labelledby=${this.label ? 'label prompt' : nothing}
          aria-label=${!this.label && this.ariaLabel ? this.ariaLabel : nothing}
          aria-describedby=${describedBy}
          aria-invalid=${this.error ? 'true' : nothing}
          @click=${this._handleBrowse}
          @dragenter=${this._handleDragOver}
          @dragover=${this._handleDragOver}
          @dragleave=${this._handleDragLeave}
          @drop=${this._handleDrop}
        >
          <span id="prompt"><slot>${prompt}</slot></span>
        </button>

        <input
          type="file"
          hidden
          tabindex="-1"
          aria-hidden="true"
          accept=${this.accept || nothing}
          ?multiple=${this.multiple}
          ?disabled=${inactive}
          @change=${this._handleInputChange}
        />

        ${
          this._files.length > 0
            ? html`
                <ul part="list" class="file-picker-list" aria-label="Chosen files">
                  ${this._files.map(
                    (file, index) => html`
                      <li part="file" class="file-picker-file">
                        <span part="file-name" class="file-picker-file-name">${file.name}</span>
                        <span part="file-size" class="file-picker-file-size"
                          >${formatSize(file.size)}</span
                        >
                        <button
                          part="remove"
                          type="button"
                          class="file-picker-remove"
                          aria-label="Remove ${file.name}"
                          ?disabled=${inactive}
                          @click=${() => this._handleRemove(index)}
                        >
                          <span aria-hidden="true">×</span>
                        </button>
                      </li>
                    `,
                  )}
                </ul>
              `
            : ''
        }
        ${
          this.error
            ? html`<div part="error-text" id="error" class="file-picker-error-text">
                ${this.error}
              </div>`
            : ''
        }
        ${
          this.helpText
            ? html`<div part="help-text" id="help" class="file-picker-help-text">
                ${this.helpText}
              </div>`
            : ''
        }
        <!-- A button cannot carry aria-required, so its description says it. -->
        ${this.required ? html`<span id="required" class="visually-hidden">Required</span>` : ''}
        <div class="visually-hidden" role="status">${this._announcement}</div>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'ae-file-picker': AeFilePicker;
  }
}
