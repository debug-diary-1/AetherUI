import { html } from 'lit';
import { expect, userEvent } from 'storybook/test';

export default {
  title: 'Components/Radio',
  tags: ['autodocs'],
  argTypes: {
    value: {
      control: { type: 'select' },
      options: ['', 'a', 'b', 'c'],
      description: 'Value of the selected radio',
    },
    disabled: {
      control: 'boolean',
      description: 'Disables every radio in the group',
    },
  },
};

const group = (args) => html`
  <input data-testid="before" aria-label="Before" />
  <ae-radio-group name="plan" value="${args.value}" ?disabled="${args.disabled}">
    <ae-radio value="a">Starter</ae-radio>
    <ae-radio value="b">Team</ae-radio>
    <ae-radio value="c">Enterprise</ae-radio>
  </ae-radio-group>
  <input data-testid="after" aria-label="After" />
`;

export const Default = {
  args: { value: 'b', disabled: false },
  render: group,
  play: async ({ canvasElement }) => {
    const radios = Array.from(canvasElement.querySelectorAll('ae-radio'));
    const radioGroup = canvasElement.querySelector('ae-radio-group');
    await radioGroup.updateComplete;

    // One tab stop: the checked radio.
    canvasElement.querySelector('[data-testid="before"]').focus();
    await userEvent.tab();
    await expect(document.activeElement).toBe(radios[1]);

    // Arrow keys move focus and selection together.
    await userEvent.keyboard('{ArrowDown}');
    await expect(document.activeElement).toBe(radios[2]);
    await expect(radioGroup.value).toBe('c');

    // Tab leaves the group.
    await userEvent.tab();
    await expect(document.activeElement).toBe(canvasElement.querySelector('[data-testid="after"]'));
  },
};

export const NoneSelected = {
  args: { value: '', disabled: false },
  render: group,
};

export const WithDisabledOption = {
  render: () => html`
    <ae-radio-group name="shipping" value="standard">
      <ae-radio value="standard">Standard</ae-radio>
      <ae-radio value="express" disabled>Express (unavailable)</ae-radio>
      <ae-radio value="pickup">Pickup</ae-radio>
    </ae-radio-group>
  `,
};

export const DisabledGroup = {
  args: { value: 'a', disabled: true },
  render: group,
};
