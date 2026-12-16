import { html } from 'lit';
import { expect, userEvent } from 'storybook/test';

export default {
  title: 'Components/Checkbox',
  tags: ['autodocs'],
  argTypes: {
    checked: { control: 'boolean', description: 'Checked state' },
    indeterminate: { control: 'boolean', description: 'Indeterminate state' },
    disabled: { control: 'boolean', description: 'Disabled state' },
    label: { control: 'text', description: 'Label text' },
  },
};

export const Default = {
  args: { checked: false, indeterminate: false, disabled: false, label: 'Accept terms' },
  render: (args) => html`
    <input data-testid="before" aria-label="Before" />
    <ae-checkbox
      ?checked="${args.checked}"
      ?indeterminate="${args.indeterminate}"
      ?disabled="${args.disabled}"
      name="terms"
    >
      ${args.label}
    </ae-checkbox>
    <input data-testid="after" aria-label="After" />
  `,
  play: async ({ canvasElement }) => {
    const checkbox = canvasElement.querySelector('ae-checkbox');
    await checkbox.updateComplete;

    canvasElement.querySelector('[data-testid="before"]').focus();
    await userEvent.tab();
    await expect(document.activeElement).toBe(checkbox);

    await userEvent.keyboard(' ');
    await expect(checkbox.checked).toBe(true);
  },
};

export const States = {
  render: () => html`
    <div style="display: flex; flex-direction: column; gap: 0.75rem;">
      <ae-checkbox>Unchecked</ae-checkbox>
      <ae-checkbox checked>Checked</ae-checkbox>
      <ae-checkbox indeterminate>Indeterminate</ae-checkbox>
      <ae-checkbox disabled>Disabled</ae-checkbox>
      <ae-checkbox disabled checked>Disabled and checked</ae-checkbox>
    </div>
  `,
};
