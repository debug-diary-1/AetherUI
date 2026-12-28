import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { chromium, expect } from '@playwright/test';
import { build } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const packages = ['tokens', 'core', 'accordion', 'datatable', 'grid', 'agent', 'mcp'];
let directory;
let browser;

function pnpm(args, options) {
  const cli = process.env.npm_execpath;
  if (cli) {
    return /\.[cm]?js$/.test(cli)
      ? execFileSync(process.execPath, [cli, ...args], options)
      : execFileSync(cli, args, options);
  }
  // Direct node invocation is supported on POSIX. Windows callers should use
  // pnpm test:consumers so npm_execpath identifies the CLI entry or native executable.
  if (process.platform === 'win32') throw new Error('Run pnpm test:consumers on Windows');
  return execFileSync('pnpm', args, options);
}

before(async () => {
  directory = await mkdtemp(join(tmpdir(), 'aetherui-consumer-'));
  const tarballs = join(directory, 'tarballs');
  await mkdir(tarballs);
  const dependencies = {};
  for (const name of packages) {
    const packageRoot = join(root, 'packages', name);
    const manifest = JSON.parse(await readFile(join(packageRoot, 'package.json'), 'utf8'));
    pnpm(['pack', '--pack-destination', tarballs], {
      cwd: packageRoot,
      stdio: 'pipe',
    });
    dependencies[manifest.name] =
      `file:./tarballs/${manifest.name.replace('@', '').replace('/', '-')}-${manifest.version}.tgz`;
  }
  const core = JSON.parse(await readFile(join(root, 'packages/core/package.json'), 'utf8'));
  const workspace = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const localPackages = { ...dependencies };
  dependencies.react = core.devDependencies.react;
  dependencies['react-dom'] = core.devDependencies['react-dom'];
  await writeFile(
    join(directory, 'package.json'),
    JSON.stringify({
      name: 'aetherui-consumer-smoke',
      private: true,
      type: 'module',
      packageManager: workspace.packageManager,
      dependencies,
    }),
  );
  await writeFile(
    join(directory, 'pnpm-workspace.yaml'),
    JSON.stringify({ overrides: localPackages, minimumReleaseAge: 0 }),
  );
  // Install as a consumer without the repository's dependency overrides. Local
  // tarballs replace unpublished internal packages; everything else uses npm.
  pnpm(['install', '--prefer-offline', '--ignore-scripts', '--no-frozen-lockfile'], {
    cwd: directory,
    stdio: 'inherit',
  });
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  if (directory) await rm(directory, { recursive: true, force: true });
});

async function consumer(t, source, repetitions = 1, markup = '<main id="surface"></main>') {
  const entry = join(directory, 'entry.tsx');
  await writeFile(entry, source);
  const result = await build({
    root: directory,
    configFile: false,
    logLevel: 'silent',
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    oxc: { jsx: { runtime: 'automatic' } },
    build: {
      write: false,
      minify: true,
      lib: { entry, name: 'Consumer', formats: ['es'] },
    },
  });
  const output = (Array.isArray(result) ? result[0] : result).output;
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, [], 'consumer must not throw browser errors');
  });
  await page.route('https://consumer.test/**', (route) => {
    const fileName = new URL(route.request().url()).pathname.split('/').at(-1);
    if (!fileName) return route.fulfill({ contentType: 'text/html', body: markup });
    const file = output.find((item) => item.fileName === fileName);
    if (!file) return route.fulfill({ status: 404, body: 'Missing bundle asset' });
    return route.fulfill({
      contentType: file.type === 'chunk' ? 'text/javascript' : 'text/css',
      body: file.type === 'chunk' ? file.code : String(file.source),
    });
  });
  await page.goto('https://consumer.test/');
  for (const asset of output.filter(
    (item) => item.type === 'asset' && item.fileName.endsWith('.css'),
  )) {
    await page.addStyleTag({ content: String(asset.source) });
  }
  for (let run = 0; run < repetitions; run += 1) {
    const entry = output.find((item) => item.type === 'chunk' && item.isEntry);
    await page.addScriptTag({
      type: 'module',
      url: `https://consumer.test/run${run}/${entry.fileName}`,
    });
  }
  return page;
}

test('the packed MCP server and validator import in Node without a DOM', () => {
  execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
      import assert from 'node:assert/strict';
      import * as mcp from '@aetherui-kit/mcp';
      import * as agent from '@aetherui-kit/agent';
      const { createAetherUiMcpServer } = mcp;
      const { validateAgentUi, validateAgentUiJson } = agent;
      assert.equal(typeof createAetherUiMcpServer, 'function');
      assert.deepEqual(Object.keys(mcp), ['createAetherUiMcpServer']);
      assert.deepEqual(Object.keys(agent).sort(), [
        'AGENT_UI_ACTION_EVENT',
        'AgentUiValidationError',
        'componentCatalog',
        'renderAgentUi',
        'validateAgentUi',
        'validateAgentUiJson',
      ]);
      await assert.rejects(import('@aetherui-kit/mcp/dist/stdin-guard.js'));
      assert.equal(validateAgentUi({version: '1', root: {component: 'ae-alert'}}).ok, true);
      const grid = (props) => ({version: '1', root: {component: 'ae-grid', props}});
      assert.equal(validateAgentUi(grid({ariaLabel: 'People', columns: [{id: 'name'}], data: [{name: 'Ada'}]})).ok, true);
      assert.equal(validateAgentUi(grid({columns: [{id: 'name', cellRenderer: 'x => x'}]})).ok, false);
      // Calculated columns and cell renderers from the packed validator: a formula is read,
      // a remote image and a link that could run script are refused.
      const issueCodes = (document) => {
        const result = validateAgentUi(document);
        return result.ok ? [] : result.issues.map((issue) => issue.code);
      };
      assert.equal(validateAgentUi(grid({
        ariaLabel: 'Orders',
        columns: [
          {id: 'qty', type: 'number'},
          {id: 'price', type: 'number'},
          {id: 'net', formula: '[price] * [qty]'},
          {id: 'site', cell: {kind: 'link'}},
        ],
        data: [{qty: 2, price: 5, site: 'https://example.org/'}],
        contextMenu: {items: ['copy', {id: 'open', label: 'Open'}]},
      })).ok, true);
      assert.deepEqual(issueCodes(grid({columns: [{id: 'n'}, {id: 'f', formula: '=SUM(A1:A9)'}]})), ['invalid-property']);
      assert.deepEqual(issueCodes(grid({
        columns: [{id: 'logo', cell: {kind: 'image'}}],
        data: [{logo: 'https://tracker.example/pixel.gif'}],
      })), ['unsafe-url']);
      assert.deepEqual(issueCodes(grid({
        columns: [{id: 'site', cell: {kind: 'link'}}],
        data: [{site: 'javascript:alert(1)'}],
      })), ['unsafe-url']);
      assert.equal(validateAgentUi(grid({
        ariaLabel: 'People',
        editMode: 'apply',
        columns: [
          {id: 'team'},
          {id: 'name', editable: true, editor: {required: true, pattern: '[A-Za-z ]{1,40}'}},
          {id: 'age', type: 'number', aggregate: 'avg', editable: true, editor: {kind: 'number', min: 0}},
        ],
        data: [{team: 'A', name: 'Ada', age: 36}],
        group: [{column: 'team'}],
        grandTotal: true,
      })).ok, true);
      const codes = (props) => validateAgentUi(grid(props)).issues.map((issue) => issue.code);
      assert.deepEqual(codes({columns: [{id: 'name', editor: {pattern: '(a+)+$'}}]}), ['unsafe-pattern']);
      assert.deepEqual(codes({columns: [{id: 'name'}], group: [{column: 'team'}]}), ['unknown-reference']);
      assert.deepEqual(codes({filters: {name: {kind: 'invalid'}}}), ['invalid-property']);
      assert.deepEqual(codes({columns: [{id: 'ae-grid:select'}]}), ['reserved-id']);
      assert.deepEqual(codes({sort: [], view: {sort: []}}), ['conflicting-properties']);
      assert.equal(validateAgentUi(grid({ariaLabel: 'People', columns: [{id: 'name'}], sort: [], view: {quickFilter: 'a'}})).ok, true);
      const input = (props) => ({version: '1', root: {component: 'ae-input', props: {label: 'Code', ...props}}});
      assert.equal(validateAgentUi(input({pattern: '[a-z0-9]+(-[a-z0-9]+)*'})).ok, true);
      assert.deepEqual(validateAgentUi(input({pattern: '(a+)+'})).issues.map((issue) => issue.code), ['unsafe-pattern']);
      assert.deepEqual(codes({locale: 'en_US'}), ['invalid-property']);
      const button = (extra) => ({version: '1', root: {component: 'ae-button', ...extra}});
      const valid = validateAgentUi(button({id: 'save', children: ['Save']}));
      assert.equal(valid.ok && Object.isFrozen(valid.document.root), true);
      for (const extra of [{id: 'x'.repeat(201)}, {slot: 'x'.repeat(201)}, {children: ['x'.repeat(20001)]}, {actions: {'ae-button-click': 'x'.repeat(201)}}]) {
        assert.deepEqual(validateAgentUi(button(extra)).issues.map((issue) => issue.code), ['limit-exceeded']);
      }
      assert.deepEqual(validateAgentUi(button({id: 'my id'})).issues.map((issue) => issue.code), ['invalid-node']);
      assert.equal(validateAgentUiJson(JSON.stringify(button({id: 'save'}))).ok, true);
      const keys = Array.from({length: 100000}, (_, index) => '"k' + index + '":1').join(',');
      const wide = validateAgentUiJson('{"version":"1","root":{"component":"ae-button","props":{' + keys + '}}}');
      assert.deepEqual(wide.issues.map((issue) => issue.code), ['limit-exceeded']);
    `,
    ],
    { cwd: directory, stdio: 'pipe' },
  );
});

test('the packed MCP command answers large requests and refuses oversized ones', async (t) => {
  const child = spawn(
    process.execPath,
    [join(directory, 'node_modules/@aetherui-kit/mcp/dist/cli.js')],
    { cwd: directory, stdio: ['pipe', 'pipe', 'pipe'] },
  );
  t.after(() => child.kill('SIGKILL'));
  const exited = once(child, 'exit');
  const answers = new Map();
  const waiting = new Map();
  let buffered = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buffered += chunk;
    for (let end = buffered.indexOf('\n'); end !== -1; end = buffered.indexOf('\n')) {
      const message = JSON.parse(buffered.slice(0, end));
      buffered = buffered.slice(end + 1);
      answers.set(message.id, message);
      waiting.get(message.id)?.(message);
    }
  });
  const answer = (id) =>
    answers.get(id) ??
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`No answer to request ${id}`)), 60_000);
      waiting.set(id, (message) => {
        clearTimeout(timer);
        resolve(message);
      });
      exited.then(() => reject(new Error(`The server exited before answering request ${id}`)));
    });
  const send = (message) =>
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  const validate = (id, document) =>
    send({
      id,
      method: 'tools/call',
      params: { name: 'validate_agent_ui', arguments: { document } },
    });
  const grid = (rows, length) => {
    const columns = Array.from({ length: 20 }, (_, index) => ({ id: `c${index}` }));
    const row = Object.fromEntries(columns.map(({ id }) => [id, 'x'.repeat(length)]));
    return {
      version: '1',
      root: {
        component: 'ae-grid',
        props: { columns, data: Array.from({ length: rows }, () => row) },
      },
    };
  };

  send({
    id: 0,
    method: 'initialize',
    params: {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'consumer-smoke', version: '1.0.0' },
    },
  });
  assert.equal((await answer(0)).result.serverInfo.name, 'aetherui');
  send({ method: 'notifications/initialized' });

  // Over 10 MiB of valid inline data: the documented row and cell limits at 100 characters a cell.
  validate(1, grid(5000, 100));
  assert.deepEqual((await answer(1)).result.structuredContent, { ok: true, nodeCount: 1 });
  // Over the 32 MiB request limit: an error for that request, and the next one is answered.
  validate(2, grid(5000, 400));
  const refused = await answer(2);
  assert.equal(refused.error.code, -32600);
  assert.equal(refused.error.data.reason, 'too-large');
  validate(3, grid(1, 1));
  assert.deepEqual((await answer(3)).result.structuredContent, { ok: true, nodeCount: 1 });

  child.stdin.end();
  assert.deepEqual(await exited, [0, null]);
});

test('the README React example receives a real button activation', async (t) => {
  const readme = await readFile(join(root, 'README.md'), 'utf8');
  const example = readme.match(/### Using with React[\s\S]*?```tsx\n([\s\S]*?)```/)?.[1];
  assert.ok(example, 'missing README React example');
  const page = await consumer(
    t,
    `${example}
    import { createRoot } from 'react-dom/client';
    window.received = [];
    console.log = (...args) => window.received.push(args[0]);
    createRoot(document.querySelector('#surface')).render(<App />);
  `,
  );
  const button = page.getByRole('button', { name: 'Click me' });
  await button.focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => window.received)).toEqual(['Button clicked!']);
});

test('the README agent example renders a registered alert', async (t) => {
  const readme = await readFile(join(root, 'README.md'), 'utf8');
  const example = readme.match(/## 🤖 Agent-generated UI[\s\S]*?```ts\n([\s\S]*?)```/)?.[1];
  assert.ok(example, 'missing README agent example');
  const page = await consumer(
    t,
    example,
    1,
    '<nav>Host navigation</nav><main id="surface"></main>',
  );
  await expect(page.getByRole('navigation')).toHaveText('Host navigation');
  await expect(page.locator('ae-alert')).toHaveText('Saved.');
  assert.equal(await page.locator('ae-alert').evaluate((element) => !!element.shadowRoot), true);
});

test('the agent README grid example renders a validated grid from packed tarballs', async (t) => {
  const readme = await readFile(join(root, 'packages/agent/README.md'), 'utf8');
  const example = readme.match(/## Data grids[\s\S]*?```ts\n([\s\S]*?)```/)?.[1];
  assert.ok(example, 'missing agent README grid example');
  const page = await consumer(
    t,
    `const showSale = (rowId: number) => { (window as any).shownSale = rowId; };
    ${example}
    import { validateAgentUi } from '@aetherui-kit/agent';
    (window as any).guarded = (document.querySelector('ae-grid') as any).clipboardOptions.guardFormulas;
    (window as any).oversized = validateAgentUi({
      version: '1',
      root: {
        component: 'ae-grid',
        props: { columns: [{ id: 'n' }], data: Array.from({ length: 5001 }, (_, n) => ({ n })) },
      },
    });`,
  );
  const grid = page.getByRole('grid', { name: 'Sales by region' });
  await expect(grid).toHaveAttribute('aria-rowcount', '3');
  await expect(grid.getByRole('columnheader')).toHaveText([/^Order/, /^Region/, /^Amount/]);
  // Sorted by amount, largest first; currency formatting comes from the column description.
  const first = page.locator('ae-grid [role="row"][aria-rowindex="2"] [role="gridcell"]');
  await expect(first).toHaveText(['1001', 'North', '$18,400.00']);
  await first.nth(1).click();
  await expect.poll(() => page.evaluate(() => window.shownSale)).toBe(1001);
  // Grids rendered from a document guard copied text against spreadsheet formulas.
  assert.equal(await page.evaluate(() => window.guarded), true);
  assert.deepEqual(await page.evaluate(() => window.oversized), {
    ok: false,
    issues: [
      {
        path: '$.root.props.data',
        code: 'limit-exceeded',
        message: 'List must have at most 5000 items.',
      },
    ],
  });
});

test('core registration remains usable when two independent bundles load all components', async (t) => {
  const page = await consumer(
    t,
    `
    import { AeInput, defineAll } from '@aetherui-kit/core';
    defineAll();
    const input = new AeInput();
    input.label = 'Name';
    document.querySelector('#surface').append(input);
  `,
    2,
  );
  await expect(page.getByRole('textbox', { name: 'Name' })).toHaveCount(2);
  await page.getByRole('textbox', { name: 'Name' }).last().fill('Ada');
  await expect(page.locator('ae-input').last()).toHaveJSProperty('value', 'Ada');
});

test('the README vanilla example upgrades and activates its button', async (t) => {
  const readme = await readFile(join(root, 'README.md'), 'utf8');
  const example = readme.match(
    /### Using with Vanilla JavaScript[\s\S]*?```html\n([\s\S]*?)```/,
  )?.[1];
  assert.ok(example, 'missing README vanilla example');
  const script = example.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script, 'missing module script');
  const page = await consumer(t, script, 1, example.replace(/<script[\s\S]*?<\/script>/g, ''));
  const activated = page.waitForEvent('console', (message) =>
    message.text().startsWith('Button clicked!'),
  );
  await page.getByRole('button', { name: 'Click me' }).click();
  await activated;
});

test('the WebMCP subpath registers tools that render validated agent documents', async (t) => {
  const page = await consumer(
    t,
    `
    import { defineAeButton } from '@aetherui-kit/core';
    import * as agent from '@aetherui-kit/agent';
    import { registerAgentUiTools } from '@aetherui-kit/agent/webmcp';
    const tools = new Map();
    Object.defineProperty(document, 'modelContext', {
      configurable: true,
      value: { async registerTool(tool) { tools.set(tool.name, tool); } },
    });
    defineAeButton();
    window.mainExports = Object.keys(agent);
    window.actions = [];
    window.result = registerAgentUiTools(document.querySelector('#surface'), {
      allowedComponents: ['ae-button'],
      onAction: (action) => window.actions.push(action.actionId),
    }).then(async (registered) => ({
      registered,
      names: [...tools.keys()],
      render: JSON.parse(await tools.get('aetherui_render_ui').execute(
        { version: '1', root: { component: 'ae-button', children: ['Save'], actions: { 'ae-button-click': 'save' } } },
        { signal: new AbortController().signal },
      )),
    }));
  `,
  );
  assert.deepEqual(await page.evaluate(() => window.result), {
    registered: true,
    names: ['aetherui_list_components', 'aetherui_render_ui'],
    render: { ok: true, nodeCount: 2 },
  });
  assert.ok(
    !(await page.evaluate(() => window.mainExports)).includes('registerAgentUiTools'),
    'WebMCP support is opt-in through its own subpath',
  );
  await page.getByRole('button', { name: 'Save' }).click();
  assert.deepEqual(await page.evaluate(() => window.actions), ['save']);
});

test('public packages keep implementation helpers internal', async (t) => {
  const page = await consumer(
    t,
    `
    import * as core from '@aetherui-kit/core';
    import * as autocomplete from '@aetherui-kit/core/autocomplete';
    import * as combo from '@aetherui-kit/core/combo';
    import * as table from '@aetherui-kit/datatable';
    import * as grid from '@aetherui-kit/grid';
    window.gridExportNames = Object.keys(grid);
    window.exportNames = [...Object.keys(core), ...Object.keys(autocomplete), ...Object.keys(combo), ...Object.keys(table), ...Object.keys(grid)];
  `,
  );
  const names = await page.evaluate(() => window.exportNames);
  assert.deepEqual((await page.evaluate(() => window.gridExportNames)).sort(), [
    'AeGrid',
    'defineAeGrid',
  ]);
  assert.deepEqual(
    names.filter((name) => /(?:Controller|Manager)$/.test(name)),
    [],
  );
  for (const name of ['sortData', 'filterData', 'getCellValue']) {
    assert.ok(!names.includes(name), `${name} is internal`);
  }
  const manifest = JSON.parse(
    await readFile(join(directory, 'node_modules/@aetherui-kit/core/package.json'), 'utf8'),
  );
  assert.ok(
    !Object.keys(manifest.exports).some((key) => key.includes('*')),
    'only documented subpaths are public',
  );
});

const tableExample = `
  import '@aetherui-kit/datatable';
  const table = document.createElement('ae-datatable');
  table.data = [{id: 'b', name: 'Grace'}, {id: 'a', name: 'Ada'}];
  table.columns = [{id: 'name', field: 'name', header: 'Name', width: '200px'}];
  table.filterable = false;
  window.sorts = [];
  window.widths = [];
  table.addEventListener('ae-datatable-sort', (event) => window.sorts.push(event.detail.direction));
  table.addEventListener('ae-datatable-resize', (event) => window.widths.push(event.detail.width));
  document.querySelector('#surface').append(table);
`;

test('a bundled registration import upgrades the DataTable', async (t) => {
  const page = await consumer(t, tableExample);
  await expect(page.locator('ae-datatable-header')).toHaveText('Name');
  await expect(page.locator('ae-datatable-cell')).toHaveText(['Grace', 'Ada']);
});

test('DataTable registration is safe when two consumer bundles load it', async (t) => {
  const page = await consumer(t, tableExample, 2);
  await expect(page.locator('ae-datatable-header')).toHaveCount(2);
  await expect(page.locator('ae-datatable-cell')).toHaveText(['Grace', 'Ada', 'Grace', 'Ada']);
});

test('DataTable sorting and resizing work from the keyboard', async (t) => {
  // Retain the registration function so this test isolates keyboard behavior
  // from the independent bare-import/tree-shaking regression above.
  const page = await consumer(
    t,
    `
    import { defineDataTableElements } from '@aetherui-kit/datatable';
    defineDataTableElements();
    ${tableExample}
  `,
  );
  const sort = page.getByRole('button', { name: 'Name', exact: true });
  await page.keyboard.press('Tab');
  await expect(sort).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('ae-datatable-cell')).toHaveText(['Ada', 'Grace']);
  await expect(page.getByRole('columnheader', { name: 'Name', exact: false })).toHaveAttribute(
    'aria-sort',
    'ascending',
  );
  await page.keyboard.press('Space');
  await expect(page.locator('ae-datatable-cell')).toHaveText(['Grace', 'Ada']);
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => window.sorts)).toEqual(['asc', 'desc', 'none']);
  await expect(page.getByRole('columnheader', { name: 'Name', exact: false })).toHaveAttribute(
    'aria-sort',
    'none',
  );
  await page.keyboard.press('Tab');
  const resize = page.getByRole('separator', { name: 'Resize Name column' });
  await expect(resize).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => page.evaluate(() => window.widths.length)).toBe(2);
  const widths = await page.evaluate(() => window.widths);
  assert.equal(widths[0] - widths[1], 10);
  await expect(resize).toHaveAttribute('aria-valuenow', String(widths[1]));
  await page.keyboard.press('Shift+ArrowRight');
  await expect(resize).toHaveAttribute('aria-valuenow', String(widths[1] + 50));
  await page.keyboard.press('Home');
  await expect(resize).toHaveAttribute('aria-valuenow', '50');
  await page.keyboard.press('ArrowLeft');
  await expect(resize).toHaveAttribute('aria-valuenow', '50');
});

test('DataTable retains mouse sorting and resize events', async (t) => {
  const page = await consumer(t, tableExample);
  await page.getByRole('button', { name: 'Name', exact: true }).click();
  await expect(page.locator('ae-datatable-cell')).toHaveText(['Ada', 'Grace']);
  const resize = page.getByRole('separator', { name: 'Resize Name column' });
  const bounds = await resize.boundingBox();
  assert.ok(bounds);
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width / 2 + 20, bounds.y + bounds.height / 2);
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.widths.length)).toBe(1);
  await expect.poll(() => page.evaluate(() => window.sorts)).toEqual(['asc']);
});

test('disabled DataTable controls are absent from keyboard navigation', async (t) => {
  const page = await consumer(
    t,
    `${tableExample}
    table.sortable = false;
    table.resizable = false;
  `,
  );
  await expect(page.getByRole('table')).toBeVisible();
  await expect(page.getByRole('columnheader')).toHaveText('Name');
  await expect(page.getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('separator')).toHaveCount(0);
});

test('DataTable sorting is stable and preserves the caller data', async (t) => {
  const page = await consumer(
    t,
    `
    import '@aetherui-kit/datatable';
    const table = document.createElement('ae-datatable');
    table.data = [{id: 'a', score: 2}, {id: 'b', score: 1}, {id: 'c', score: 2}];
    table.columns = [{id: 'id', field: 'id', header: 'ID'}, {id: 'score', field: 'score', header: 'Score'}];
    table.filterable = false;
    document.querySelector('#surface').append(table);
  `,
  );
  await page.getByRole('button', { name: 'Score', exact: true }).click();
  await expect(page.locator('ae-datatable-cell')).toHaveText(['b', '1', 'a', '2', 'c', '2']);
  assert.deepEqual(
    await page.locator('ae-datatable').evaluate((table) => table.data.map((row) => row.id)),
    ['a', 'b', 'c'],
  );
});

test('DataTable column and global filters compose through the public interface', async (t) => {
  const page = await consumer(
    t,
    `
    import '@aetherui-kit/datatable';
    const table = document.createElement('ae-datatable');
    table.data = [{name: 'Ada', team: 'Platform'}, {name: 'Grace', team: 'Compiler'}, {name: 'Linus', team: 'Platform'}];
    table.columns = [{id: 'name', field: 'name', header: 'Name'}, {id: 'team', field: 'team', header: 'Team'}];
    window.filters = [];
    table.addEventListener('ae-datatable-filter', (event) => window.filters.push(event.detail));
    document.querySelector('#surface').append(table);
  `,
  );
  await expect(page.locator('ae-datatable-cell')).toHaveCount(6);
  await page
    .locator('ae-datatable')
    .evaluate((table) => table.handleColumnFilter('team', 'platform'));
  await expect(page.locator('ae-datatable-cell')).toHaveText([
    'Ada',
    'Platform',
    'Linus',
    'Platform',
  ]);
  await page.getByPlaceholder('Search...').fill('ada');
  await expect(page.locator('ae-datatable-cell')).toHaveText(['Ada', 'Platform']);
  await expect
    .poll(() => page.evaluate(() => window.filters.at(-1)))
    .toEqual({ globalFilter: 'ada', filterState: [{ id: 'team', value: 'platform' }] });
});

const pagingHelpers = `
  import '@aetherui-kit/datatable';
  window.rows = (count) =>
    Array.from({length: count}, (_, index) => ({id: 'r' + (index + 1), name: 'Row ' + (index + 1)}));
  window.columns = [{id: 'name', field: 'name', header: 'Name'}];
`;

test('DataTable renders every row while pagination is off', async (t) => {
  const page = await consumer(
    t,
    `${pagingHelpers}
    const table = document.createElement('ae-datatable');
    table.data = window.rows(25);
    table.columns = window.columns;
    table.filterable = false;
    document.querySelector('#surface').append(table);
  `,
  );
  const table = page.locator('ae-datatable');
  await expect(page.locator('ae-datatable-row')).toHaveCount(25);
  await expect(page.locator('ae-datatable-cell').last()).toHaveText('Row 25');
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toHaveCount(0);
  await table.evaluate((element) => (element.paginated = true));
  await expect(page.locator('ae-datatable-row')).toHaveCount(10);
  await expect(table.getByText('Page 1 of 3', { exact: true })).toBeVisible();
  await table.evaluate((element) => (element.paginated = false));
  await expect(page.locator('ae-datatable-row')).toHaveCount(25);
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toHaveCount(0);
});

test('DataTable honours a page size set before its data', async (t) => {
  const page = await consumer(
    t,
    `${pagingHelpers}
    const table = document.createElement('ae-datatable');
    table.id = 'by-property';
    table.paginated = true;
    table.pageSize = 4;
    table.filterable = false;
    document.querySelector('#surface').append(table);
  `,
    1,
    '<main id="surface"><ae-datatable id="by-attribute" paginated page-size="5"></ae-datatable></main>',
  );
  for (const [id, size, pages] of [
    ['by-attribute', 5, 3],
    ['by-property', 4, 3],
  ]) {
    const table = page.locator(`#${id}`);
    await expect(table).toHaveJSProperty('pageSize', size);
    await table.evaluate(async (element) => {
      await element.updateComplete;
      element.columns = window.columns;
      element.data = window.rows(12);
    });
    await expect(table.locator('ae-datatable-row')).toHaveCount(size);
    await expect(table.getByText(`Page 1 of ${pages}`, { exact: true })).toBeVisible();
    await expect(table.getByText(`Showing 1-${size} of 12 items`, { exact: true })).toBeVisible();
  }
});

test('DataTable draws whole pages in bounded time whatever its page size is', async (t) => {
  const page = await consumer(
    t,
    `${pagingHelpers}
    const table = document.createElement('ae-datatable');
    table.id = 'sized';
    table.paginated = true;
    table.filterable = false;
    table.columns = window.columns;
    table.data = window.rows(23);
    document.querySelector('#surface').append(table);
  `,
    1,
    '<main id="surface"></main>',
  );
  const table = page.locator('#sized');
  const started = Date.now();
  for (const [size, rows, pages] of [
    [0.4, 1, 23],
    [2.7, 2, 12],
    ['4', 4, 6],
    [3e15, 23, 1],
    [1e300, 23, 1],
    ['Infinity', 23, 1],
    [-5, 23, 1],
    ['NaN', 23, 1],
    ['several', 23, 1],
    [null, 23, 1],
  ]) {
    await table.evaluate(async (element, value) => {
      element.pageSize = value === 'Infinity' ? Infinity : value === 'NaN' ? NaN : value;
      await element.updateComplete;
    }, size);
    await expect(table.locator('ae-datatable-row'), `page size ${size}`).toHaveCount(rows);
    await expect(table.getByText(`Page 1 of ${pages}`, { exact: true })).toBeVisible();
    await expect(table.getByText(`Showing 1-${rows} of 23 items`, { exact: true })).toBeVisible();
  }
  // Seconds, not frames: the ten updates take a fraction of this.
  assert.ok(Date.now() - started < 30_000);
});

test('DataTable keeps its page size and a valid page when data is re-assigned', async (t) => {
  const page = await consumer(
    t,
    `${pagingHelpers}
    const table = document.createElement('ae-datatable');
    table.data = window.rows(12);
    table.columns = window.columns;
    table.paginated = true;
    table.pageSize = 5;
    document.querySelector('#surface').append(table);
  `,
  );
  const table = page.locator('ae-datatable');
  const rows = page.locator('ae-datatable-row');
  const cells = page.locator('ae-datatable-cell');
  await expect(rows).toHaveCount(5);
  await page.getByRole('button', { name: 'Last', exact: true }).click();
  await expect(cells).toHaveText(['Row 11', 'Row 12']);
  await table.evaluate((element) => (element.data = window.rows(23)));
  await expect(table.getByText('Page 3 of 5', { exact: true })).toBeVisible();
  await expect(cells).toHaveText(['Row 11', 'Row 12', 'Row 13', 'Row 14', 'Row 15']);
  await table.evaluate((element) => (element.data = window.rows(7)));
  await expect(table.getByText('Page 2 of 2', { exact: true })).toBeVisible();
  await expect(cells).toHaveText(['Row 6', 'Row 7']);
  await table.evaluate((element) => (element.pageSize = 4));
  await expect(table.getByText('Page 1 of 2', { exact: true })).toBeVisible();
  await expect(cells).toHaveText(['Row 1', 'Row 2', 'Row 3', 'Row 4']);
  await table.evaluate((element) => element.setAttribute('page-size', '3'));
  await expect(table.getByText('Page 1 of 3', { exact: true })).toBeVisible();
  await expect(rows).toHaveCount(3);
  await page.getByRole('button', { name: 'Last', exact: true }).click();
  await expect(cells).toHaveText(['Row 7']);
  await page.getByRole('textbox', { name: 'Search rows' }).fill('Row 2');
  await expect(cells).toHaveText(['Row 2']);
  await expect(table.getByText('Page 1 of 1', { exact: true })).toBeVisible();
  await expect(table.getByText('Showing 1-1 of 1 items', { exact: true })).toBeVisible();
});

test('toast subpath exports helpers and registers its element in a production bundle', async (t) => {
  const page = await consumer(
    t,
    `
    import { showToast, createToastHelpers } from '@aetherui-kit/core/toast';
    showToast({message: 'Saved', duration: 0});
    window.helpers = Object.keys(createToastHelpers());
  `,
  );
  await expect(page.locator('ae-toast')).toHaveCount(1);
  assert.equal(await page.locator('ae-toast').evaluate((el) => !!el.shadowRoot), true);
  assert.deepEqual(await page.evaluate(() => window.helpers), [
    'info',
    'success',
    'warning',
    'error',
  ]);
});

for (const [theme, token] of [
  ['light.css', '--ae-text-primary'],
  ['dark.css', '--ae-color-primary'],
  ['minimal.css', '--ae-color-primary'],
]) {
  test(`documented ${theme} theme import applies its tokens in a production bundle`, async (t) => {
    const page = await consumer(t, `import '@aetherui-kit/tokens/${theme}';`);
    const value = await page.evaluate(
      (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim(),
      token,
    );
    assert.notEqual(value, '', `${theme} must define ${token}`);
  });
}

test('themes.css switches between light and dark by data-theme', async (t) => {
  const page = await consumer(t, `import '@aetherui-kit/tokens/themes.css';`);
  const textColor = () =>
    page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--ae-text-primary').trim(),
    );
  const light = await textColor();
  await page.evaluate(() => (document.documentElement.dataset.theme = 'dark'));
  const dark = await textColor();
  await page.evaluate(() => delete document.documentElement.dataset.theme);

  assert.notEqual(light, '');
  assert.notEqual(dark, '');
  assert.notEqual(dark, light);
  assert.equal(await textColor(), light);
});

test('bare core component imports survive production tree shaking', async (t) => {
  const page = await consumer(
    t,
    `import '@aetherui-kit/core/button';`,
    1,
    '<ae-button>Ready</ae-button>',
  );
  await expect(page.getByRole('button', { name: 'Ready' })).toBeVisible();
});

test('every core constructor reuses the registered class across independent bundles', async (t) => {
  const page = await consumer(
    t,
    `
    import { AeButton, AeAutocomplete, AeCombo, defineAll } from '@aetherui-kit/core';
    defineAll();
    for (const Constructor of [AeButton, AeAutocomplete, AeCombo]) {
      const element = new Constructor();
      if (!(document.createElement(element.localName) instanceof Constructor)) throw new Error('constructor mismatch');
      document.querySelector('#surface').append(element);
    }
  `,
    2,
  );
  for (const tag of ['ae-button', 'ae-autocomplete', 'ae-combo'])
    await expect(page.locator(tag)).toHaveCount(2);
});

const selectionExample = `${tableExample}
  table.selectable = true;
  table.filterable = true;
  table.data = [{id: 'b', name: 'Bravo'}, {id: 0, name: 'Zero'}, {_id: 'mongo', name: 'Mongo'}, {name: 'Anonymous'}];
  window.selections = [];
  table.addEventListener('ae-datatable-select', event => window.selections.push(event.detail.selectedRows));
`;

test('DataTable selection shares stable keys across row, header and filtered views', async (t) => {
  const page = await consumer(t, selectionExample);
  const all = page.getByRole('checkbox', { name: 'Select all rows', exact: true });
  await all.check();
  await expect
    .poll(() => page.evaluate(() => window.selections.at(-1).slice().sort()))
    .toEqual(['0', 'b', 'mongo', '{"name":"Anonymous"}'].sort());
  await expect(page.locator('ae-datatable-row[selected]')).toHaveCount(4);
  await page.getByRole('checkbox', { name: 'Select row 2', exact: true }).uncheck();
  await expect(all).not.toBeChecked();
  await expect(all).toHaveJSProperty('indeterminate', true);
  await page.getByRole('button', { name: 'Name', exact: true }).click();
  await expect(page.locator('ae-datatable-row[selected]')).toHaveCount(3);
  await page.getByRole('textbox', { name: 'Search rows' }).fill('Zero');
  await expect(all).not.toBeChecked();
  await all.check();
  await expect(page.locator('ae-datatable-row[selected]')).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => window.selections.at(-1))).toContain('0');
});

test('DataTable single selection toggles and follows mode changes', async (t) => {
  const page = await consumer(t, `${selectionExample} table.selectionMode = 'single';`);
  await expect(page.getByRole('checkbox', { name: 'Select all rows', exact: true })).toHaveCount(0);
  const first = page.getByRole('checkbox', { name: 'Select row 1', exact: true });
  const second = page.getByRole('checkbox', { name: 'Select row 2', exact: true });
  await first.check();
  await second.check();
  await expect(first).not.toBeChecked();
  await expect.poll(() => page.evaluate(() => window.selections.at(-1))).toEqual(['0']);
  await second.uncheck();
  await expect.poll(() => page.evaluate(() => window.selections.at(-1))).toEqual([]);
  await page.locator('ae-datatable').evaluate((table) => (table.selectionMode = 'multiple'));
  await page.getByRole('checkbox', { name: 'Select all rows', exact: true }).check();
  await expect(page.locator('ae-datatable-row[selected]')).toHaveCount(4);
});

test('DataTable accessible names track host labels and edited header text', async (t) => {
  const page = await consumer(t, tableExample);
  await page
    .locator('ae-datatable')
    .evaluate((table) => table.setAttribute('aria-label', 'People'));
  await expect(page.getByRole('table', { name: 'People' })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Name', exact: true })).toBeVisible();
  await page.locator('ae-datatable-header').evaluate((header) => {
    const text = [...header.childNodes].find(
      (node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim(),
    );
    text.data = 'Person';
  });
  await expect(page.getByRole('separator', { name: 'Resize Person column' })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Person', exact: true })).toBeVisible();
});

test('DataTable resize values track layout and remain within their announced bounds', async (t) => {
  const page = await consumer(t, `${tableExample} table.style.display = 'none';`);
  await page.locator('ae-datatable').evaluate((table) => (table.style.display = 'block'));
  const header = page.locator('ae-datatable-header');
  const resize = page.getByRole('separator', { name: 'Resize Name column' });
  for (const width of [240, 350]) {
    await header.evaluate((el, width) => (el.style.width = width + 'px'), width);
    await expect(resize).toHaveAttribute('aria-valuenow', String(width));
    await expect(resize).toHaveAttribute('aria-valuetext', `${width} pixels`);
    assert.ok(Number(await resize.getAttribute('aria-valuemax')) >= width);
    await expect(page.getByRole('columnheader', { name: 'Name', exact: true })).toBeVisible();
  }
});

test('non-sortable DataTable headers omit automatic sort state', async (t) => {
  const page = await consumer(t, `${tableExample} table.sortable = false;`);
  const header = page.getByRole('columnheader', { name: 'Name', exact: true });
  await expect(header).not.toHaveAttribute('aria-sort');
  await header.evaluate((el) => {
    el.setAttribute('aria-sort', 'other');
    el.align = 'right';
  });
  await expect(header).toHaveAttribute('aria-sort', 'other');
});

test('alert registration is synchronous in a split ESM consumer', async (t) => {
  const page = await consumer(
    t,
    `
    import { defineAeAlert } from '@aetherui-kit/core/alert';
    defineAeAlert();
    window.registeredImmediately = !!customElements.get('ae-alert');
    document.querySelector('#surface').append(document.createElement('ae-alert'));
  `,
  );
  assert.equal(await page.evaluate(() => window.registeredImmediately), true);
});

test('the grid README quick start registers and renders <ae-grid>', async (t) => {
  const readme = await readFile(join(root, 'packages/grid/README.md'), 'utf8');
  const example = readme.match(/## Quick start[\s\S]*?```html\n([\s\S]*?)```/)?.[1];
  assert.ok(example, 'missing grid README quick start');
  const script = example.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script, 'missing module script');
  const page = await consumer(t, script, 1, example.replace(/<script[\s\S]*?<\/script>/g, ''));
  const grid = page.locator('ae-grid');
  // One of the two rows passes the example's filter; the header row counts as a row.
  await expect(grid).toHaveAttribute('aria-rowcount', '2');
  await expect(grid).toHaveAttribute('role', 'grid');
  await expect(page.getByRole('columnheader', { name: 'Total' })).toHaveAttribute(
    'aria-sort',
    'descending',
  );
  const cells = page.locator('ae-grid [role="row"][aria-rowindex="2"] [role="gridcell"]');
  await expect(cells).toHaveCount(5);
  await expect(page.getByRole('gridcell', { name: 'Ada Lovelace' })).toBeVisible();
  await expect(page.getByRole('gridcell', { name: '$120.50' })).toBeVisible();
  await expect(page.getByRole('gridcell', { name: 'Yes', exact: true })).toBeVisible();
  assert.equal(
    await grid.evaluate((el) => el.constructor.version),
    JSON.parse(await readFile(join(root, 'packages/grid/package.json'), 'utf8')).version,
  );
});

const gridExample = `
  import { defineAeGrid } from '@aetherui-kit/grid';
  defineAeGrid();
  const grid = document.createElement('ae-grid');
  grid.setAttribute('aria-label', 'People');
  grid.style.height = '300px';
  grid.columns = [{ id: 'name', header: 'Name' }, { id: 'age', header: 'Age', type: 'number' }];
  grid.data = [{ name: 'Grace', age: 85 }, { name: 'Ada', age: 36 }, { name: 'Linus', age: 54 }];
  window.focusEvents = [];
  grid.addEventListener('ae-grid-cell-focus', (event) =>
    window.focusEvents.push([event.detail.rowIndex, event.detail.columnId, event.detail.value ?? null]));
  document.querySelector('#surface').append(grid);
`;

test('grid keyboard navigation and header sorting work from a packed tarball', async (t) => {
  // Two bundles on one page: registration must stay idempotent.
  const page = await consumer(t, gridExample, 2);
  await expect(page.locator('ae-grid')).toHaveCount(2);
  const grid = page.locator('ae-grid').first();
  const cell = (row, column) =>
    grid.locator(`[role="row"][aria-rowindex="${row}"] [aria-colindex="${column}"]`);
  await page.keyboard.press('Tab');
  await expect(cell(1, 1)).toBeFocused();
  await expect(cell(1, 1)).toHaveText('Name');
  await page.keyboard.press('Enter');
  await expect(cell(1, 1)).toHaveAttribute('aria-sort', 'ascending');
  await expect(cell(2, 1)).toHaveText('Ada');
  await expect(cell(4, 1)).toHaveText('Linus');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  await expect(cell(2, 2)).toBeFocused();
  await expect(cell(2, 2)).toHaveText('36');
  await page.keyboard.press('Control+End');
  await expect(cell(4, 2)).toBeFocused();
  await page.keyboard.press('Home');
  await expect(cell(4, 1)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect(cell(1, 1)).toBeFocused();
  assert.deepEqual(await page.evaluate(() => window.focusEvents), [
    [0, 'name', 'Ada'],
    [0, 'age', 36],
    [2, 'age', 54],
    [2, 'name', 'Linus'],
    [1, 'name', 'Grace'],
    [0, 'name', 'Ada'],
    [-1, 'name', null],
  ]);
  // One tab stop: the next Tab leaves the first grid for the second.
  await page.keyboard.press('Tab');
  await expect(
    page.locator('ae-grid').last().locator('[role="row"][aria-rowindex="1"] [aria-colindex="1"]'),
  ).toBeFocused();
});

test('grid sorts and filters 60,000 rows in its worker from a minified bundle', async (t) => {
  const page = await consumer(
    t,
    `
    import '@aetherui-kit/grid/define';
    const n = 60000;
    const value = new Float64Array(n);
    const label = [];
    for (let i = 0; i < n; i++) {
      value[i] = (i * 7919) % n;
      label.push('n' + (i % 100));
    }
    const grid = document.createElement('ae-grid');
    grid.setAttribute('aria-label', 'Numbers');
    grid.style.height = '300px';
    grid.columns = [{ id: 'value', type: 'number' }, { id: 'label' }];
    grid.data = { columns: { value, label }, rowCount: n };
    document.querySelector('#surface').append(grid);
    window.warnings = [];
    console.warn = (...args) => window.warnings.push(String(args[0]));
    grid.sort = [{ column: 'label', direction: 'desc' }, { column: 'value', direction: 'asc' }];
    grid.filters = { value: { kind: 'number', op: 'lt', value: 30000 } };
    window.result = grid.updateComplete.then(() => {
      const busy = grid.getAttribute('aria-busy');
      return grid.whenIdle().then(() => {
        const sorted = {
          busy,
          rows: grid.rowCount,
          first: grid.getRowIds(0, 5),
          last: grid.getRowIds(grid.rowCount - 2),
        };
        grid.quickFilter = 'N42 7';
        return grid.whenIdle().then(() => ({
          ...sorted,
          quick: grid.getRowIds(),
          warnings: window.warnings,
        }));
      });
    });
  `,
  );
  const n = 60000;
  const expected = [];
  for (let i = 0; i < n; i++) if ((i * 7919) % n < 30000) expected.push(i);
  expected.sort((a, b) => (b % 100) - (a % 100) || ((a * 7919) % n) - ((b * 7919) % n) || a - b);
  assert.deepEqual(await page.evaluate(() => window.result), {
    // aria-busy while the worker runs shows the work left the main thread.
    busy: 'true',
    rows: expected.length,
    first: expected.slice(0, 5),
    last: expected.slice(-2),
    // The quick filter narrows the same sorted rows: every word in some column.
    quick: expected.filter((i) => i % 100 === 42 && String((i * 7919) % n).includes('7')),
    // A worker that failed to start or run would have warned and fallen back.
    warnings: [],
  });
});
