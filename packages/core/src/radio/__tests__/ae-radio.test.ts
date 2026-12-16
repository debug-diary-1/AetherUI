import { expect, fixture, html, oneEvent } from '@open-wc/testing';
import type { AeRadio, AeRadioGroup } from '../index.js';
import '../index.js';

describe('ae-radio', () => {
  it('uses radio semantics and reports user selection', async () => {
    const element = await fixture<AeRadio>(html`<ae-radio value="daily">Daily</ae-radio>`);
    const selected = oneEvent(element, 'ae-radio-change');

    element.click();
    const event = (await selected) as CustomEvent<{ checked: boolean; value: string }>;

    expect(event.detail).to.deep.equal({ checked: true, value: 'daily' });
    expect(element.checked).to.be.true;
  });

  it('coordinates name, value, and disabled state through a group', async () => {
    const group = await fixture<AeRadioGroup>(html`
      <ae-radio-group name="frequency" value="weekly" disabled>
        <ae-radio value="daily">Daily</ae-radio>
        <ae-radio value="weekly">Weekly</ae-radio>
      </ae-radio-group>
    `);
    await group.updateComplete;
    const radios = Array.from(group.querySelectorAll('ae-radio'));
    await Promise.all(radios.map((radio) => radio.updateComplete));

    expect(radios[0].name).to.equal('frequency');
    expect(radios[0].disabled).to.be.true;
    expect(radios[0].checked).to.be.false;
    expect(radios[1].checked).to.be.true;
  });
});

type Group = AeRadioGroup;

async function settle(group: Group) {
  await group.updateComplete;
  const radios = Array.from(group.querySelectorAll('ae-radio'));
  await Promise.all(radios.map((radio) => radio.updateComplete));
  return radios;
}

async function groupFixture(template: ReturnType<typeof html>) {
  const group = await fixture<Group>(template);
  const radios = await settle(group);
  return { group, radios };
}

function press(target: Element, key: string) {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    composed: true,
    cancelable: true,
  });
  target.dispatchEvent(event);
  return event;
}

const tabStops = (radios: Element[]) => radios.map((radio) => radio.getAttribute('tabindex'));

describe('ae-radio registration and focus', () => {
  it('registers both elements', () => {
    expect(customElements.get('ae-radio')).to.exist;
    expect(customElements.get('ae-radio-group')).to.exist;
  });

  it('a standalone radio is a tab stop and takes focus on the host', async () => {
    const element = await fixture<AeRadio>(html`<ae-radio value="a">A</ae-radio>`);

    expect(element.getAttribute('tabindex')).to.equal('0');
    element.focus();
    expect(document.activeElement).to.equal(element);
    expect(element.shadowRoot!.activeElement).to.equal(null);
    await expect(element).to.be.accessible();
  });

  it('a standalone radio keeps a provided tabindex and has none while disabled', async () => {
    const custom = await fixture<AeRadio>(html`<ae-radio tabindex="-1">A</ae-radio>`);
    expect(custom.getAttribute('tabindex')).to.equal('-1');

    const element = await fixture<AeRadio>(html`<ae-radio disabled>A</ae-radio>`);
    expect(element.hasAttribute('tabindex')).to.be.false;
    element.disabled = false;
    await element.updateComplete;
    expect(element.getAttribute('tabindex')).to.equal('0');
    element.disabled = true;
    await element.updateComplete;
    expect(element.hasAttribute('tabindex')).to.be.false;
  });

  it('does not select while disabled', async () => {
    const element = await fixture<AeRadio>(html`<ae-radio disabled>A</ae-radio>`);
    element.click();
    press(element, ' ');
    expect(element.checked).to.be.false;
  });

  it('selects with Space', async () => {
    const element = await fixture<AeRadio>(html`<ae-radio value="a">A</ae-radio>`);
    const selected = oneEvent(element, 'ae-radio-change');

    press(element, ' ');

    expect(((await selected) as CustomEvent).detail).to.deep.equal({ checked: true, value: 'a' });
  });
});

describe('ae-radio-group keyboard pattern', () => {
  const three = () => html`
    <ae-radio-group name="size" value="m">
      <ae-radio value="s">Small</ae-radio>
      <ae-radio value="m">Medium</ae-radio>
      <ae-radio value="l">Large</ae-radio>
    </ae-radio-group>
  `;

  it('is accessible', async () => {
    const { group } = await groupFixture(three());
    await expect(group).to.be.accessible();
  });

  it('makes the checked radio the only tab stop', async () => {
    const { radios } = await groupFixture(three());
    expect(tabStops(radios)).to.deep.equal(['-1', '0', '-1']);
  });

  it('makes the first enabled radio the tab stop when nothing is checked', async () => {
    const { radios } = await groupFixture(html`
      <ae-radio-group name="size">
        <ae-radio value="s" disabled>Small</ae-radio>
        <ae-radio value="m">Medium</ae-radio>
        <ae-radio value="l">Large</ae-radio>
      </ae-radio-group>
    `);

    expect(tabStops(radios)).to.deep.equal(['-1', '0', '-1']);
    expect(radios.some((radio) => radio.checked)).to.be.false;
  });

  it('moves the tab stop when value is set from script', async () => {
    const { group, radios } = await groupFixture(three());

    group.value = 'l';
    await settle(group);

    expect(radios.map((radio) => radio.checked)).to.deep.equal([false, false, true]);
    expect(tabStops(radios)).to.deep.equal(['-1', '-1', '0']);
  });

  it('moves focus and selection with arrow keys, reporting both events once', async () => {
    const { group, radios } = await groupFixture(three());
    const radioEvents: unknown[] = [];
    const groupEvents: unknown[] = [];
    group.addEventListener('ae-radio-change', (e) => radioEvents.push((e as CustomEvent).detail));
    group.addEventListener('ae-radio-group-change', (e) =>
      groupEvents.push((e as CustomEvent).detail),
    );
    radios[1].focus();

    const event = press(radios[1], 'ArrowDown');
    await settle(group);

    expect(event.defaultPrevented).to.be.true;
    expect(group.value).to.equal('l');
    expect(radios.map((radio) => radio.checked)).to.deep.equal([false, false, true]);
    expect(document.activeElement).to.equal(radios[2]);
    expect(tabStops(radios)).to.deep.equal(['-1', '-1', '0']);
    expect(radioEvents).to.deep.equal([{ checked: true, value: 'l' }]);
    expect(groupEvents).to.deep.equal([{ value: 'l' }]);
  });

  it('treats ArrowRight as next and ArrowUp/ArrowLeft as previous', async () => {
    const { group, radios } = await groupFixture(three());

    press(radios[1], 'ArrowRight');
    await settle(group);
    expect(group.value).to.equal('l');

    press(radios[2], 'ArrowUp');
    await settle(group);
    expect(group.value).to.equal('m');

    press(radios[1], 'ArrowLeft');
    await settle(group);
    expect(group.value).to.equal('s');
  });

  it('wraps at both ends', async () => {
    const { group, radios } = await groupFixture(three());

    press(radios[2], 'ArrowDown');
    await settle(group);
    expect(group.value).to.equal('s');

    press(radios[0], 'ArrowUp');
    await settle(group);
    expect(group.value).to.equal('l');
    expect(document.activeElement).to.equal(radios[2]);
  });

  it('jumps to the first and last radio with Home and End', async () => {
    const { group, radios } = await groupFixture(three());

    press(radios[1], 'End');
    await settle(group);
    expect(group.value).to.equal('l');

    press(radios[2], 'Home');
    await settle(group);
    expect(group.value).to.equal('s');
    expect(document.activeElement).to.equal(radios[0]);
  });

  it('skips individually disabled radios and keeps them disabled', async () => {
    const { group, radios } = await groupFixture(html`
      <ae-radio-group name="size" value="s">
        <ae-radio value="s">Small</ae-radio>
        <ae-radio value="m" disabled>Medium</ae-radio>
        <ae-radio value="l">Large</ae-radio>
      </ae-radio-group>
    `);

    press(radios[0], 'ArrowDown');
    await settle(group);

    expect(radios[1].disabled).to.be.true;
    expect(group.value).to.equal('l');
    expect(tabStops(radios)).to.deep.equal(['-1', '-1', '0']);
  });

  it('has no tab stop and ignores arrows while disabled, then restores radios', async () => {
    const { group, radios } = await groupFixture(html`
      <ae-radio-group name="size" value="s" disabled>
        <ae-radio value="s">Small</ae-radio>
        <ae-radio value="m" disabled>Medium</ae-radio>
        <ae-radio value="l">Large</ae-radio>
      </ae-radio-group>
    `);

    expect(tabStops(radios)).to.deep.equal(['-1', '-1', '-1']);
    press(radios[0], 'ArrowDown');
    await settle(group);
    expect(group.value).to.equal('s');

    group.disabled = false;
    await settle(group);
    expect(radios.map((radio) => radio.disabled)).to.deep.equal([false, true, false]);
    expect(tabStops(radios)).to.deep.equal(['0', '-1', '-1']);
  });

  it('leaves other keys alone', async () => {
    const { radios } = await groupFixture(three());
    expect(press(radios[1], 'Tab').defaultPrevented).to.be.false;
    expect(press(radios[1], 'a').defaultPrevented).to.be.false;
  });

  it('follows a click with the tab stop', async () => {
    const { group, radios } = await groupFixture(three());

    radios[0].click();
    await settle(group);

    expect(group.value).to.equal('s');
    expect(tabStops(radios)).to.deep.equal(['0', '-1', '-1']);
  });

  it('releases the tab stop of a radio that leaves the group', async () => {
    const { group, radios } = await groupFixture(three());
    const container = group.parentElement!;

    container.append(radios[0]);
    await new Promise((resolve) => setTimeout(resolve));
    await settle(group);

    expect(radios[0].getAttribute('tabindex')).to.equal('0');
    expect(tabStops(radios.slice(1))).to.deep.equal(['0', '-1']);
  });

  it('moves the tab stop off a radio that becomes disabled', async () => {
    const { group, radios } = await groupFixture(three());

    radios[1].disabled = true;
    await settle(group);
    await new Promise((resolve) => setTimeout(resolve));

    expect(tabStops(radios)).to.deep.equal(['0', '-1', '-1']);
  });
});
