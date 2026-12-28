import { expect } from '@open-wc/testing';
import { defineAll } from '@aetherui-kit/core';
import { renderAgentUi, validateAgentUi } from '../src/index';

defineAll();

const doc = (root: unknown) => ({ version: '1', root });
const issuesOf = (input: unknown): string[] => {
  const result = validateAgentUi(input);
  return result.ok ? [] : result.issues.map((issue) => `${issue.code} ${issue.path}`);
};

/** A form of the page with a place for a document inside it. */
const hostForm = () => {
  const form = document.createElement('form');
  const container = document.createElement('div');
  form.append(container);
  document.body.append(form);
  const events: string[] = [];
  for (const type of ['submit', 'reset']) {
    form.addEventListener(type, (event) => {
      event.preventDefault();
      events.push(type);
    });
  }
  return { form, container, events };
};

describe('a document inside a form of the page', () => {
  it('cannot give a button a type', () => {
    for (const type of ['submit', 'reset', 'button']) {
      expect(
        issuesOf(doc({ component: 'ae-button', props: { type }, children: ['Save'] })),
      ).to.deep.equal(['unknown-property $.root.props.type']);
    }
    const result = validateAgentUi(doc({ component: 'ae-button', props: { type: 'submit' } }));
    expect(result.ok).to.equal(false);
    if (!result.ok) expect(result.issues[0].message).to.include('host application');
  });

  it('cannot switch Enter submission back on', () => {
    expect(
      issuesOf(doc({ component: 'ae-input', props: { noSubmitOnEnter: false } })),
    ).to.deep.equal(['unknown-property $.root.props.noSubmitOnEnter']);
  });

  it('reports a button click as an action and leaves the form alone', async () => {
    const { form, container, events } = hostForm();
    const actions: string[] = [];
    renderAgentUi(
      container,
      doc({
        component: 'ae-button',
        children: ['Save'],
        actions: { 'ae-button-click': 'save' },
      }),
      { onAction: (action) => actions.push(action.actionId) },
    );
    const button = container.querySelector('ae-button')!;
    await (button as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    button.shadowRoot!.querySelector('button')!.click();
    expect(actions).to.deep.equal(['save']);
    expect(events).to.deep.equal([]);
    form.remove();
  });

  it('does not submit the form on Enter in an input', async () => {
    const { form, container, events } = hostForm();
    const submit = document.createElement('button');
    let clicks = 0;
    submit.addEventListener('click', () => clicks++);
    form.append(submit);
    renderAgentUi(container, doc({ component: 'ae-input', props: { name: 'q', value: 'tea' } }));
    const input = container.querySelector('ae-input')!;
    await (input as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    expect(input.hasAttribute('no-submit-on-enter')).to.equal(true);
    input.shadowRoot!.querySelector('input')!.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
    expect(clicks).to.equal(0);
    expect(events).to.deep.equal([]);

    submit.remove();
    input.shadowRoot!.querySelector('input')!.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
    expect(events).to.deep.equal([]);
    form.remove();
  });
});
