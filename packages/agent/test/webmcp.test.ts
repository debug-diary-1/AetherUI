import { expect } from '@open-wc/testing';
import { defineAeGrid } from '@aetherui-kit/grid';
import type { AeGrid } from '@aetherui-kit/grid';
import { registerAgentUiTools } from '../src/webmcp';
import type { AgentUiAction } from '../src/index';

interface FakeTool {
  name: string;
  title?: string;
  description: string;
  inputSchema?: Record<string, unknown>;
  annotations?: Record<string, boolean>;
  execute(input: unknown, options: { signal: AbortSignal }): unknown;
}

/** Mirrors the WebMCP registration contract: unique names, AbortSignal unregistration. */
class FakeModelContext extends EventTarget {
  readonly tools = new Map<string, FakeTool>();
  failOn?: string;

  async registerTool(tool: FakeTool, options: { signal?: AbortSignal } = {}): Promise<void> {
    if (tool.name === this.failOn || this.tools.has(tool.name)) {
      throw new DOMException(`Duplicate tool name "${tool.name}"`, 'InvalidStateError');
    }
    if (options.signal?.aborted) return;
    this.tools.set(tool.name, tool);
    options.signal?.addEventListener('abort', () => this.tools.delete(tool.name), { once: true });
  }

  async call(
    name: string,
    input: unknown,
    signal = new AbortController().signal,
  ): Promise<unknown> {
    const tool = this.tools.get(name);
    if (!tool) throw new Error(`No tool named ${name}`);
    return JSON.parse(String(await tool.execute(input, { signal })));
  }
}

const saveDocument = {
  version: '1',
  root: {
    component: 'ae-button',
    id: 'save',
    children: ['Save'],
    actions: { 'ae-button-click': 'save-profile' },
  },
};

describe('@aetherui-kit/agent/webmcp', () => {
  let modelContext: FakeModelContext;
  let surface: HTMLElement;

  beforeEach(() => {
    modelContext = new FakeModelContext();
    Object.defineProperty(document, 'modelContext', { configurable: true, value: modelContext });
    surface = document.createElement('section');
    surface.textContent = 'existing content';
  });

  afterEach(() => {
    delete (document as { modelContext?: unknown }).modelContext;
  });

  it('reports no support and registers nothing when the browser lacks WebMCP', async () => {
    Object.defineProperty(document, 'modelContext', { configurable: true, value: undefined });

    expect(await registerAgentUiTools(surface, { allowedComponents: ['ae-button'] })).to.equal(
      false,
    );
    expect(modelContext.tools.size).to.equal(0);
  });

  it('registers a read-only discovery tool and a render tool limited to allowed components', async () => {
    expect(
      await registerAgentUiTools(surface, { allowedComponents: ['ae-button', 'ae-alert'] }),
    ).to.equal(true);

    expect([...modelContext.tools.keys()]).to.have.members([
      'aetherui_list_components',
      'aetherui_render_ui',
    ]);
    const list = modelContext.tools.get('aetherui_list_components')!;
    const render = modelContext.tools.get('aetherui_render_ui')!;
    expect(list.annotations).to.deep.equal({ readOnlyHint: true });
    expect(render.annotations).to.deep.equal({ readOnlyHint: false });

    const schema = render.inputSchema as {
      required: string[];
      $defs: { node: { properties: { component: { enum: string[] } } } };
    };
    expect(schema.required).to.deep.equal(['version', 'root']);
    expect(schema.$defs.node.properties.component.enum).to.deep.equal(['ae-alert', 'ae-button']);
  });

  it('offers structured property schemas only for allowed components', async () => {
    type Schema = { $defs: Record<string, unknown> & { node: { allOf?: unknown[] } } };
    await registerAgentUiTools(surface, { allowedComponents: ['ae-button'] });
    const plain = modelContext.tools.get('aetherui_render_ui')!.inputSchema as Schema;
    expect(plain.$defs.node.allOf).to.have.length(1);
    expect(Object.keys(plain.$defs).sort()).to.deep.equal([
      'ae-button.actions',
      'ae-button.props',
      'jsonValue',
      'node',
    ]);
    expect(plain.$defs['ae-button.props']).to.have.property('additionalProperties', false);
    expect(plain.$defs['ae-button.actions']).to.have.nested.property(
      'properties.ae-button-click.maxLength',
      200,
    );

    await registerAgentUiTools(surface, { allowedComponents: ['ae-grid'], toolPrefix: 'grid' });
    const withGrid = modelContext.tools.get('grid_render_ui')!.inputSchema as Schema;
    expect(withGrid.$defs.node.allOf).to.have.length(1);
    expect(withGrid.$defs['ae-grid.props']).to.have.nested.property(
      'properties.columns.maxItems',
      200,
    );

    const [grid] = (await modelContext.call('grid_list_components', {})) as Array<{
      tagName: string;
      properties: Array<{ name: string }>;
      events: string[];
      notes: string[];
    }>;
    expect(grid.tagName).to.equal('ae-grid');
    expect(grid.properties.map((property) => property.name)).to.include.members([
      'ariaLabel',
      'columns',
      'data',
      'view',
    ]);
    expect(grid.events).to.include('ae-grid-select').and.not.include('ae-grid-render');
    expect(grid.notes.join(' ')).to.match(/5,000 rows/);
  });

  it('applies the document limits and reports ids as the agent wrote them', async () => {
    await registerAgentUiTools(surface, {
      allowedComponents: ['ae-tabs', 'ae-tab', 'ae-tab-panel', 'ae-alert'],
      shareState: true,
      maxDepth: Number.NaN,
      maxNodes: Infinity,
    });
    type Result = { ok: boolean; nodeCount?: number; issues: Array<{ code: string }> };
    const render = async (root: unknown) =>
      (await modelContext.call('aetherui_render_ui', { version: '1', root })) as Result;

    let deep: Record<string, unknown> = { component: 'ae-alert' };
    for (let index = 0; index < 20_000; index += 1) {
      deep = { component: 'ae-alert', children: [deep] };
    }
    const tooDeep = await render(deep);
    expect(tooDeep.ok).to.equal(false);
    expect(tooDeep.issues).to.have.length(1);
    expect(tooDeep.issues[0].code).to.equal('limit-exceeded');

    const tooLong = await render({ component: 'ae-alert', id: 'x'.repeat(201) });
    expect(tooLong.issues.map((issue) => issue.code)).to.deep.equal(['limit-exceeded']);
    expect(surface.children).to.have.length(0);

    const rendered = await render({
      component: 'ae-tabs',
      id: 'settings',
      props: { value: 'profile' },
      children: [{ component: 'ae-tab', props: { id: 'profile' }, children: ['Profile'] }],
    });
    expect(rendered).to.deep.equal({ ok: true, nodeCount: 3 });
    expect(surface.firstElementChild!.id).to.match(/^aeui-\d+-settings$/);
    expect((surface.firstElementChild as HTMLElement & { value: string }).value).to.match(
      /^aeui-\d+-profile$/,
    );
    const state = (await modelContext.call('aetherui_get_ui_state', {})) as {
      components: unknown;
    };
    expect(state.components).to.deep.equal({
      settings: { component: 'ae-tabs', state: { value: 'profile' } },
    });
  });

  it('applies grid limits to documents an in-browser agent renders', async () => {
    await registerAgentUiTools(surface, { allowedComponents: ['ae-grid'] });
    const columns = [{ id: 'n', type: 'number' }];

    const rejected = (await modelContext.call('aetherui_render_ui', {
      version: '1',
      root: {
        component: 'ae-grid',
        props: { columns, data: Array.from({ length: 5001 }, (_, n) => ({ n })) },
      },
    })) as { ok: boolean; issues: Array<{ path: string; code: string }> };
    expect(rejected.ok).to.equal(false);
    expect(rejected.issues.map(({ code, path }) => `${code} ${path}`)).to.deep.equal([
      'limit-exceeded $.root.props.data',
    ]);
    expect(surface.textContent).to.equal('existing content');

    expect(
      await modelContext.call('aetherui_render_ui', {
        version: '1',
        root: {
          component: 'ae-grid',
          props: { ariaLabel: 'Numbers', columns, data: [{ n: 1 }, { n: 2 }] },
        },
      }),
    ).to.deep.equal({ ok: true, nodeCount: 1 });
    expect(surface.querySelector('ae-grid')).to.have.property('ariaLabel', 'Numbers');
  });

  it('describes only the allowed components, including their slots and events', async () => {
    await registerAgentUiTools(surface, { allowedComponents: ['ae-button'] });

    const components = (await modelContext.call('aetherui_list_components', {})) as Array<{
      tagName: string;
      description: string;
      properties: Array<{ name: string; type: string }>;
      events: string[];
      slots: Array<{ name: string }>;
    }>;

    expect(components.map((component) => component.tagName)).to.deep.equal(['ae-button']);
    const [button] = components;
    expect(button.description).to.be.a('string').and.not.equal('');
    expect(button.properties.map((property) => property.name)).to.include('variant');
    expect(button.events).to.include('ae-button-click');
    expect(button.slots.map((slot) => slot.name)).to.include('');
  });

  it('renders a valid document and delivers user actions to the host, not the agent', async () => {
    const actions: AgentUiAction[] = [];
    await registerAgentUiTools(surface, {
      allowedComponents: ['ae-button'],
      onAction: (action) => actions.push(action),
    });

    expect(await modelContext.call('aetherui_render_ui', saveDocument)).to.deep.equal({
      ok: true,
      nodeCount: 2,
    });
    const button = surface.querySelector('ae-button')!;
    expect(button.textContent).to.equal('Save');

    button.dispatchEvent(new CustomEvent('ae-button-click'));
    expect(actions.map((action) => action.actionId)).to.deep.equal(['save-profile']);
  });

  it('returns validation issues and leaves the surface untouched', async () => {
    await registerAgentUiTools(surface, { allowedComponents: ['ae-button'] });

    const result = (await modelContext.call('aetherui_render_ui', {
      version: '1',
      root: { component: 'ae-alert', children: ['Not allowed'] },
    })) as { ok: boolean; issues: Array<{ path: string; code: string }> };

    expect(result.ok).to.equal(false);
    expect(result.issues).to.deep.include({
      path: '$.root.component',
      code: 'unknown-component',
      message: 'Component "ae-alert" is not allowed.',
    });
    expect(surface.textContent).to.equal('existing content');
  });

  it('applies the host policy limits to agent documents', async () => {
    await registerAgentUiTools(surface, { allowedComponents: ['ae-button'], maxNodes: 1 });

    const result = (await modelContext.call('aetherui_render_ui', saveDocument)) as {
      ok: boolean;
      issues: Array<{ code: string }>;
    };
    expect(result.ok).to.equal(false);
    expect(result.issues.map((issue) => issue.code)).to.deep.equal(['limit-exceeded']);
  });

  it('replaces the previous render and releases its action listeners', async () => {
    const actions: AgentUiAction[] = [];
    await registerAgentUiTools(surface, {
      allowedComponents: ['ae-button'],
      onAction: (action) => actions.push(action),
    });
    await modelContext.call('aetherui_render_ui', saveDocument);
    const first = surface.querySelector('ae-button')!;

    await modelContext.call('aetherui_render_ui', {
      version: '1',
      root: { component: 'ae-button', children: ['Cancel'] },
    });
    first.dispatchEvent(new CustomEvent('ae-button-click'));

    expect(surface.querySelector('ae-button')!.textContent).to.equal('Cancel');
    expect(actions).to.deep.equal([]);
  });

  it('does not render once the agent cancels the call', async () => {
    await registerAgentUiTools(surface, { allowedComponents: ['ae-button'] });
    const controller = new AbortController();
    controller.abort();

    let error: unknown;
    try {
      await modelContext.call('aetherui_render_ui', saveDocument, controller.signal);
    } catch (caught) {
      error = caught;
    }
    expect((error as DOMException)?.name).to.equal('AbortError');
    expect(surface.textContent).to.equal('existing content');
  });

  it('unregisters its tools when the host aborts the signal', async () => {
    const controller = new AbortController();
    await registerAgentUiTools(surface, {
      allowedComponents: ['ae-button'],
      signal: controller.signal,
    });

    controller.abort();
    expect(modelContext.tools.size).to.equal(0);
  });

  it('reports false and registers nothing when the host signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();

    expect(
      await registerAgentUiTools(surface, {
        allowedComponents: ['ae-button'],
        signal: controller.signal,
      }),
    ).to.equal(false);
    expect(modelContext.tools.size).to.equal(0);
  });

  it('reports false when the host aborts while registration is in progress', async () => {
    const controller = new AbortController();
    const registerTool = modelContext.registerTool.bind(modelContext);
    modelContext.registerTool = async (tool, options) => {
      await registerTool(tool, options);
      controller.abort();
    };

    expect(
      await registerAgentUiTools(surface, {
        allowedComponents: ['ae-button'],
        signal: controller.signal,
      }),
    ).to.equal(false);
    expect(modelContext.tools.size).to.equal(0);
  });

  it('uses a tool prefix and surface description so several surfaces can coexist', async () => {
    await registerAgentUiTools(surface, {
      allowedComponents: ['ae-button'],
      toolPrefix: 'checkout',
      surfaceDescription: 'The order summary panel.',
    });

    expect([...modelContext.tools.keys()]).to.have.members([
      'checkout_list_components',
      'checkout_render_ui',
    ]);
    expect(modelContext.tools.get('checkout_render_ui')!.description).to.contain(
      'The order summary panel.',
    );
  });

  it('rejects invalid tool prefixes before registering anything', async () => {
    let error: unknown;
    try {
      await registerAgentUiTools(surface, { allowedComponents: ['ae-button'], toolPrefix: 'a b' });
    } catch (caught) {
      error = caught;
    }
    expect(error).to.be.instanceOf(TypeError);
    expect(modelContext.tools.size).to.equal(0);
  });

  it('rolls back a partial registration when one tool name is taken', async () => {
    modelContext.failOn = 'aetherui_render_ui';

    let error: unknown;
    try {
      await registerAgentUiTools(surface, { allowedComponents: ['ae-button'] });
    } catch (caught) {
      error = caught;
    }
    expect((error as DOMException)?.name).to.equal('InvalidStateError');
    expect(modelContext.tools.size).to.equal(0);
  });
});

describe('@aetherui-kit/agent/webmcp two-way tools', () => {
  let modelContext: FakeModelContext;
  let surface: HTMLElement;
  const formDocument = {
    version: '1',
    root: {
      component: 'ae-alert',
      id: 'panel',
      children: [
        { component: 'ae-input', id: 'email' },
        { component: 'ae-checkbox', id: 'terms' },
        {
          component: 'ae-button',
          id: 'submit',
          children: ['Submit'],
          actions: { 'ae-button-click': 'submit-form' },
        },
        { component: 'ae-button', children: ['Untracked'] },
      ],
    },
  };
  const allowedComponents = ['ae-alert', 'ae-input', 'ae-checkbox', 'ae-button'];

  beforeEach(() => {
    modelContext = new FakeModelContext();
    Object.defineProperty(document, 'modelContext', { configurable: true, value: modelContext });
    surface = document.createElement('section');
  });

  afterEach(() => {
    delete (document as { modelContext?: unknown }).modelContext;
  });

  it('shares nothing back with the agent unless the host opts in', async () => {
    await registerAgentUiTools(surface, { allowedComponents });

    expect([...modelContext.tools.keys()]).to.have.members([
      'aetherui_list_components',
      'aetherui_render_ui',
    ]);
  });

  it('marks shared user input as untrusted, read-only content', async () => {
    await registerAgentUiTools(surface, {
      allowedComponents,
      shareState: true,
      shareActions: true,
    });

    for (const name of ['aetherui_get_ui_state', 'aetherui_wait_for_action']) {
      expect(modelContext.tools.get(name)!.annotations).to.deep.equal({
        readOnlyHint: true,
        untrustedContentHint: true,
      });
    }
  });

  it('reports the current values of identified components', async () => {
    await registerAgentUiTools(surface, { allowedComponents, shareState: true });
    expect(await modelContext.call('aetherui_get_ui_state', {})).to.deep.equal({
      ok: false,
      reason: 'nothing-rendered',
    });

    await modelContext.call('aetherui_render_ui', formDocument);
    Object.assign(surface.querySelector('[id$="-email"]')!, { value: 'ada@example.com' });
    Object.assign(surface.querySelector('[id$="-terms"]')!, { checked: true });

    expect(await modelContext.call('aetherui_get_ui_state', {})).to.deep.equal({
      ok: true,
      components: {
        panel: { component: 'ae-alert', state: {} },
        email: { component: 'ae-input', state: { value: 'ada@example.com' } },
        terms: { component: 'ae-checkbox', state: { checked: true } },
        submit: { component: 'ae-button', state: {} },
      },
    });
  });

  it('shares the selection and view of a rendered grid as state', async () => {
    defineAeGrid();
    document.body.append(surface);
    try {
      await registerAgentUiTools(surface, { allowedComponents: ['ae-grid'], shareState: true });
      await modelContext.call('aetherui_render_ui', {
        version: '1',
        root: {
          component: 'ae-grid',
          id: 'people',
          props: {
            ariaLabel: 'People',
            rowId: 'name',
            selectionMode: 'multiple',
            columns: [{ id: 'name', width: 120 }],
            data: [{ name: 'Ada' }, { name: 'Grace' }],
            sort: [{ column: 'name', direction: 'desc' }],
          },
        },
      });
      const grid = surface.querySelector('ae-grid') as AeGrid;
      grid.selectedRowIds = ['Grace'];
      await grid.whenIdle();

      expect(await modelContext.call('aetherui_get_ui_state', {})).to.deep.equal({
        ok: true,
        components: {
          people: {
            component: 'ae-grid',
            state: {
              selectedRowIds: ['Grace'],
              view: {
                sort: [{ column: 'name', direction: 'desc' }],
                filters: {},
                quickFilter: '',
                columnOrder: ['name'],
                columnWidths: { name: 120 },
                pinned: { left: [], right: [] },
                hidden: [],
              },
            },
          },
        },
      });
    } finally {
      surface.remove();
    }
  });

  it('returns an action that happened before the agent asked, with JSON-safe detail', async () => {
    const hostActions: string[] = [];
    await registerAgentUiTools(surface, {
      allowedComponents,
      shareActions: true,
      onAction: (action) => hostActions.push(action.actionId),
    });
    await modelContext.call('aetherui_render_ui', formDocument);

    surface.querySelector('[id$="-submit"]')!.dispatchEvent(
      new CustomEvent('ae-button-click', {
        detail: { sourceEvent: new Event('click'), count: 1 },
      }),
    );

    expect(await modelContext.call('aetherui_wait_for_action', {})).to.deep.equal({
      ok: true,
      action: {
        actionId: 'submit-form',
        componentId: 'submit',
        component: 'ae-button',
        eventName: 'ae-button-click',
        detail: { count: 1 },
      },
    });
    expect(hostActions).to.deep.equal(['submit-form']);
  });

  it('waits for the next action and includes the state when state is shared', async () => {
    await registerAgentUiTools(surface, {
      allowedComponents,
      shareState: true,
      shareActions: true,
    });
    await modelContext.call('aetherui_render_ui', formDocument);

    const pending = modelContext.call('aetherui_wait_for_action', {});
    Object.assign(surface.querySelector('[id$="-email"]')!, { value: 'grace@example.com' });
    surface.querySelector('[id$="-submit"]')!.dispatchEvent(new CustomEvent('ae-button-click'));

    const result = (await pending) as {
      action: { actionId: string };
      state: { components: Record<string, { state: unknown }> };
    };
    expect(result.action.actionId).to.equal('submit-form');
    expect(result.state.components.email.state).to.deep.equal({ value: 'grace@example.com' });
  });

  it('delivers each action once, in order', async () => {
    await registerAgentUiTools(surface, { allowedComponents, shareActions: true });
    await modelContext.call('aetherui_render_ui', formDocument);
    const submit = surface.querySelector('[id$="-submit"]')!;
    submit.dispatchEvent(new CustomEvent('ae-button-click', { detail: { count: 1 } }));
    submit.dispatchEvent(new CustomEvent('ae-button-click', { detail: { count: 2 } }));

    const first = (await modelContext.call('aetherui_wait_for_action', {})) as {
      action: { detail: unknown };
    };
    const second = (await modelContext.call('aetherui_wait_for_action', {})) as {
      action: { detail: unknown };
    };
    expect([first.action.detail, second.action.detail]).to.deep.equal([{ count: 1 }, { count: 2 }]);
  });

  it('reports a timeout when the user does not act', async () => {
    await registerAgentUiTools(surface, { allowedComponents, shareActions: true });
    await modelContext.call('aetherui_render_ui', formDocument);

    expect(
      await modelContext.call('aetherui_wait_for_action', { timeoutSeconds: 1 }),
    ).to.deep.equal({ ok: false, reason: 'timeout' });
  });

  it('reports when there is nothing to wait on', async () => {
    await registerAgentUiTools(surface, { allowedComponents, shareActions: true });

    expect(await modelContext.call('aetherui_wait_for_action', {})).to.deep.equal({
      ok: false,
      reason: 'nothing-rendered',
    });
  });

  it('ends a pending wait and drops queued actions when the surface is replaced', async () => {
    await registerAgentUiTools(surface, { allowedComponents, shareActions: true });
    await modelContext.call('aetherui_render_ui', formDocument);
    surface.querySelector('[id$="-submit"]')!.dispatchEvent(new CustomEvent('ae-button-click'));
    await modelContext.call('aetherui_render_ui', formDocument);

    const pending = modelContext.call('aetherui_wait_for_action', { timeoutSeconds: 5 });
    await modelContext.call('aetherui_render_ui', formDocument);

    expect(await pending).to.deep.equal({ ok: false, reason: 'replaced' });
  });

  it('ends a pending wait when the host unregisters the tools', async () => {
    const controller = new AbortController();
    await registerAgentUiTools(surface, {
      allowedComponents,
      shareActions: true,
      signal: controller.signal,
    });
    await modelContext.call('aetherui_render_ui', formDocument);
    const execute = modelContext.tools.get('aetherui_wait_for_action')!.execute;

    const pending = execute({}, { signal: new AbortController().signal });
    controller.abort();

    expect(JSON.parse(String(await pending))).to.deep.equal({ ok: false, reason: 'unregistered' });
  });

  it('stops waiting when the agent cancels the call', async () => {
    await registerAgentUiTools(surface, { allowedComponents, shareActions: true });
    await modelContext.call('aetherui_render_ui', formDocument);
    const call = new AbortController();

    const pending = modelContext.call('aetherui_wait_for_action', {}, call.signal);
    call.abort();

    let error: unknown;
    try {
      await pending;
    } catch (caught) {
      error = caught;
    }
    expect((error as DOMException)?.name).to.equal('AbortError');
  });
});

/**
 * Runs against the browser's own WebMCP implementation (the test runner enables
 * Chromium's WebMCP feature, named WebMCPTesting before Chrome 160). Agents call
 * executeTool with an input object and receive JSON text.
 */
describe('@aetherui-kit/agent/webmcp in Chromium', () => {
  interface RegisteredTool {
    name: string;
    annotations?: { readOnlyHint?: boolean };
  }
  interface NativeModelContext {
    getTools(): Promise<RegisteredTool[]>;
    executeTool(tool: RegisteredTool, input: object): Promise<string>;
  }
  const modelContext = (): NativeModelContext =>
    (document as unknown as { modelContext: NativeModelContext }).modelContext;
  const tool = async (name: string): Promise<RegisteredTool | undefined> =>
    (await modelContext().getTools()).find((candidate) => candidate.name === name);

  let registration: AbortController;
  beforeEach(() => {
    registration = new AbortController();
  });
  afterEach(() => registration.abort());

  it('exposes the tools to agents and renders their documents into the surface', async () => {
    const surface = document.createElement('section');
    const actions: string[] = [];
    expect(
      await registerAgentUiTools(surface, {
        allowedComponents: ['ae-button'],
        toolPrefix: 'native',
        signal: registration.signal,
        onAction: (action) => actions.push(action.actionId),
      }),
    ).to.equal(true);

    expect((await tool('native_list_components'))?.annotations?.readOnlyHint).to.equal(true);
    const render = (await tool('native_render_ui'))!;
    const rejected = JSON.parse(
      await modelContext().executeTool(render, { version: '1', root: { component: 'script' } }),
    );
    expect(rejected.ok).to.equal(false);

    const rendered = JSON.parse(await modelContext().executeTool(render, saveDocument));
    expect(rendered).to.deep.equal({ ok: true, nodeCount: 2 });
    surface.querySelector('ae-button')!.dispatchEvent(new CustomEvent('ae-button-click'));
    expect(actions).to.deep.equal(['save-profile']);
  });

  it('lets an agent wait for the user and read what they entered', async () => {
    const surface = document.createElement('section');
    await registerAgentUiTools(surface, {
      allowedComponents: ['ae-input', 'ae-button'],
      toolPrefix: 'native_two_way',
      shareState: true,
      shareActions: true,
      signal: registration.signal,
    });
    await modelContext().executeTool((await tool('native_two_way_render_ui'))!, {
      version: '1',
      root: {
        component: 'ae-button',
        id: 'confirm',
        children: ['Confirm'],
        actions: { 'ae-button-click': 'confirm' },
      },
    });

    const pending = modelContext().executeTool((await tool('native_two_way_wait_for_action'))!, {
      timeoutSeconds: 5,
    });
    surface.querySelector('[id$="-confirm"]')!.dispatchEvent(new CustomEvent('ae-button-click'));

    const result = JSON.parse(await pending);
    expect(result.action.actionId).to.equal('confirm');
    expect(result.state.components.confirm.component).to.equal('ae-button');
    expect((await tool('native_two_way_get_ui_state'))?.annotations).to.include({
      readOnlyHint: true,
      untrustedContentHint: true,
    });
  });

  it('unregisters from the browser when the host aborts', async () => {
    await registerAgentUiTools(document.createElement('section'), {
      allowedComponents: ['ae-button'],
      toolPrefix: 'native_abort',
      signal: registration.signal,
    });
    expect(await tool('native_abort_render_ui')).to.exist;

    registration.abort();
    expect(await tool('native_abort_render_ui')).to.equal(undefined);
    expect(await tool('native_abort_list_components')).to.equal(undefined);
  });

  it('surfaces the browser rejection of a duplicate surface registration', async () => {
    const options = {
      allowedComponents: ['ae-button'],
      toolPrefix: 'native_duplicate',
      signal: registration.signal,
    };
    await registerAgentUiTools(document.createElement('section'), options);

    let error: unknown;
    try {
      await registerAgentUiTools(document.createElement('section'), options);
    } catch (caught) {
      error = caught;
    }
    expect((error as DOMException)?.name).to.equal('InvalidStateError');
    expect(await tool('native_duplicate_render_ui')).to.exist;
  });
});
