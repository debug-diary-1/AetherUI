import { css } from 'lit';

/**
 * File picker component styles
 */
export const filePickerStyles = css`
  :host {
    display: block;
  }

  [hidden] {
    display: none;
  }

  .file-picker-base {
    display: flex;
    flex-direction: column;
    gap: var(--ae-file-picker-gap, 0.5rem);
  }

  .file-picker-label {
    display: block;
    font-size: var(--ae-file-picker-label-font-size, 0.875rem);
    font-weight: var(--ae-file-picker-label-font-weight, 500);
    color: var(--ae-file-picker-label-color);
    line-height: 1.25rem;
  }

  .required-indicator {
    color: var(--ae-file-picker-required-color);
    margin-left: 0.125rem;
  }

  .file-picker-dropzone {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.25rem;
    width: 100%;
    box-sizing: border-box;
    min-height: var(--ae-file-picker-min-height, 5rem);
    padding: var(--ae-file-picker-padding, 1rem);
    border: var(--ae-file-picker-border);
    border-radius: var(--ae-file-picker-border-radius, 0.375rem);
    background: var(--ae-file-picker-bg);
    color: var(--ae-file-picker-color);
    font: inherit;
    font-size: var(--ae-file-picker-font-size, 0.875rem);
    text-align: center;
    cursor: pointer;
    transition:
      border-color 0.2s ease,
      background-color 0.2s ease;
  }

  .file-picker-dropzone:hover:not(:disabled) {
    border-color: var(--ae-file-picker-border-hover);
  }

  .file-picker-dropzone:focus-visible {
    outline: 2px solid var(--ae-file-picker-focus-ring);
    outline-offset: 2px;
    border-color: var(--ae-file-picker-border-focus);
  }

  .file-picker-dropzone.dragging {
    border-color: var(--ae-file-picker-border-focus);
    background: var(--ae-file-picker-bg-dragging);
  }

  .file-picker-dropzone.error {
    border-color: var(--ae-file-picker-border-error);
  }

  .file-picker-dropzone:disabled {
    background: var(--ae-file-picker-bg-disabled);
    color: var(--ae-file-picker-color-disabled);
    cursor: not-allowed;
  }

  .file-picker-list {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .file-picker-file {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.375rem 0.5rem;
    border: 1px solid var(--ae-file-picker-file-border-color);
    border-radius: var(--ae-file-picker-border-radius, 0.375rem);
    background: var(--ae-file-picker-file-bg);
    color: var(--ae-file-picker-color);
    font-size: var(--ae-file-picker-font-size, 0.875rem);
  }

  .file-picker-file-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .file-picker-file-size {
    flex-shrink: 0;
    color: var(--ae-file-picker-file-meta-color);
    font-variant-numeric: tabular-nums;
  }

  .file-picker-remove {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    width: 1.5rem;
    height: 1.5rem;
    padding: 0;
    border: none;
    border-radius: 0.25rem;
    background: transparent;
    color: var(--ae-file-picker-remove-color);
    font: inherit;
    line-height: 1;
    cursor: pointer;
  }

  .file-picker-remove:hover:not(:disabled) {
    background: var(--ae-file-picker-remove-bg-hover);
    color: var(--ae-file-picker-remove-color-hover);
  }

  .file-picker-remove:focus-visible {
    outline: 2px solid var(--ae-file-picker-focus-ring);
    outline-offset: 1px;
  }

  .file-picker-remove:disabled {
    color: var(--ae-file-picker-color-disabled);
    cursor: not-allowed;
  }

  .file-picker-help-text {
    font-size: 0.75rem;
    color: var(--ae-file-picker-help-text-color);
  }

  .file-picker-error-text {
    font-size: 0.75rem;
    color: var(--ae-file-picker-error-text-color);
  }

  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    padding: 0;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
    border: 0;
  }
`;
