import { expect, fixture, html, oneEvent } from '@open-wc/testing';
import { type AeAutocomplete, defineAeAutocomplete } from '../index.js';

defineAeAutocomplete();

describe('ae-autocomplete', () => {
  it('renders an accessible combobox with consumer-provided options', async () => {
    const element = await fixture<AeAutocomplete>(html`<ae-autocomplete></ae-autocomplete>`);
    element.options = ['Alpha', 'Beta'];
    element.ariaLabel = 'Search destinations';
    await element.updateComplete;

    const input = element.shadowRoot!.querySelector<HTMLInputElement>('input')!;
    expect(input.getAttribute('role')).to.equal('combobox');
    expect(input.getAttribute('aria-label')).to.equal('Search destinations');
    expect(element.options.map((option) => option.text)).to.deep.equal(['Alpha', 'Beta']);
  });

  it('emits a structured change event when the user types', async () => {
    const element = await fixture<AeAutocomplete>(html`<ae-autocomplete></ae-autocomplete>`);
    const input = element.shadowRoot!.querySelector<HTMLInputElement>('input')!;
    const changed = oneEvent(element, 'ae-autocomplete-change');

    input.value = 'Al';
    input.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true }));
    const event = (await changed) as CustomEvent<{ value: string }>;

    expect(event.detail.value).to.equal('Al');
    expect(element.value).to.equal('Al');
  });

  it('exposes the open list and its highlighted option', async () => {
    const element = await fixture<AeAutocomplete>(html`
      <ae-autocomplete
        aria-label="Country"
        .options=${['Austria', 'Australia', 'Brazil']}
      ></ae-autocomplete>
    `);
    const root = element.shadowRoot!;
    const input = root.querySelector('input')!;
    expect(input.hasAttribute('aria-activedescendant')).to.be.false;

    input.focus();
    input.value = 'Au';
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    await element.updateComplete;

    const listbox = root.getElementById(input.getAttribute('aria-controls')!)!;
    expect(listbox.getAttribute('role')).to.equal('listbox');
    expect(listbox.getAttribute('aria-label')).to.equal('Country');
    const active = () => root.getElementById(input.getAttribute('aria-activedescendant')!)!;
    expect(active().textContent!.trim()).to.equal('Austria');
    await expect(element).to.be.accessible();

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    await element.updateComplete;
    expect(active().textContent!.trim()).to.equal('Australia');
    expect(active().getAttribute('aria-selected')).to.equal('true');

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await element.updateComplete;
    expect(input.hasAttribute('aria-activedescendant')).to.be.false;
    await expect(element).to.be.accessible();
  });

  it('exposes option groups by name', async () => {
    const element = await fixture<AeAutocomplete>(html`
      <ae-autocomplete
        aria-label="Food"
        .options=${[
          { id: 'apple', text: 'Apple', group: 'Fruit' },
          { id: 'carrot', text: 'Carrot', group: 'Vegetables' },
          { id: 'grape', text: 'Grape', group: 'Fruit', disabled: true },
        ]}
      ></ae-autocomplete>
    `);
    element.setValue('a');
    await element.updateComplete;
    const root = element.shadowRoot!;
    const groups = [...root.querySelectorAll('[role="group"]')];
    expect(
      groups.map((group) =>
        root.getElementById(group.getAttribute('aria-labelledby')!)!.textContent!.trim(),
      ),
    ).to.deep.equal(['Fruit', 'Vegetables']);
    expect(root.querySelector('[aria-disabled="true"]')!.textContent!.trim()).to.equal('Grape');
    await expect(element).to.be.accessible();
  });
});
