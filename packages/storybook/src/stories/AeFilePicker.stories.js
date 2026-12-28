import { html } from 'lit';
import { expect, userEvent } from 'storybook/test';

export default {
  title: 'Components/FilePicker',
  tags: ['autodocs'],
  argTypes: {
    label: { control: 'text', description: 'Label text' },
    accept: { control: 'text', description: 'Accepted types, as for a native file input' },
    multiple: { control: 'boolean', description: 'Allow more than one file' },
    disabled: { control: 'boolean', description: 'Disabled state' },
    required: { control: 'boolean', description: 'Require at least one file' },
    maxSize: { control: 'number', description: 'Largest size of one file, in bytes' },
    maxFiles: { control: 'number', description: 'Most files in the list' },
    helpText: { control: 'text', description: 'Help text' },
    error: { control: 'text', description: 'Error message' },
  },
};

const render = (args) => html`
  <ae-file-picker
    label="${args.label}"
    accept="${args.accept ?? ''}"
    ?multiple="${args.multiple}"
    ?disabled="${args.disabled}"
    ?required="${args.required}"
    .maxSize="${args.maxSize}"
    .maxFiles="${args.maxFiles}"
    help-text="${args.helpText ?? ''}"
    error="${args.error ?? ''}"
    @ae-file-picker-change="${(e) => console.log('Files:', e.detail.files)}"
    @ae-file-picker-reject="${(e) => console.log('Rejected:', e.detail.rejected)}"
  ></ae-file-picker>
`;

export const Default = {
  args: { label: 'Statement', multiple: false, disabled: false, required: false },
  render,
  play: async ({ canvasElement }) => {
    const picker = canvasElement.querySelector('ae-file-picker');
    await picker.updateComplete;
    const input = picker.shadowRoot.querySelector('input[type="file"]');
    const file = new File(['a,b\n1,2\n'], 'report.csv', { type: 'text/csv' });

    await userEvent.upload(input, file);
    await picker.updateComplete;
    expect(picker.files.map((f) => f.name)).toEqual(['report.csv']);

    await userEvent.click(picker.shadowRoot.querySelector('[part="remove"]'));
    await picker.updateComplete;
    expect(picker.files).toEqual([]);
  },
};

export const Multiple = {
  args: {
    label: 'Photos',
    accept: 'image/*',
    multiple: true,
    maxFiles: 3,
    maxSize: 5 * 1024 * 1024,
    helpText: 'Up to 3 images, 5 MB each',
  },
  render,
};

export const States = {
  render: () => html`
    <div style="display: flex; flex-direction: column; gap: 1.5rem; max-width: 28rem;">
      <ae-file-picker label="Required" required></ae-file-picker>
      <ae-file-picker label="With an error" error="The upload failed. Try again."></ae-file-picker>
      <ae-file-picker label="Disabled" disabled></ae-file-picker>
    </div>
  `,
};
