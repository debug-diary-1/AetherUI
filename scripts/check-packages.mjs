#!/usr/bin/env node

import { gzipSync } from 'node:zlib';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const packageDirectories = ['core', 'tokens', 'accordion', 'grid', 'agent', 'mcp', 'router'];
const failures = [];

function collectTargets(value, targets = []) {
  if (typeof value === 'string' && value.startsWith('./')) targets.push(value);
  if (value && typeof value === 'object') {
    Object.values(value).forEach((entry) => collectTargets(entry, targets));
  }
  return targets;
}

function collectFiles(directory) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(directory, entry.name);
    return entry.isDirectory() ? collectFiles(path) : [path];
  });
}

for (const directory of packageDirectories) {
  const packageRoot = resolve(root, 'packages', directory);
  const manifestPath = resolve(packageRoot, 'package.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const label = manifest.name ?? directory;

  if (manifest.private) failures.push(`${label}: publishable package is private`);
  if (manifest.license !== 'MIT') failures.push(`${label}: expected MIT license metadata`);
  if (!/^\d+\.\d+\.\d+/.test(manifest.version ?? '')) failures.push(`${label}: invalid version`);
  if (!Array.isArray(manifest.files) || !manifest.files.includes('dist')) {
    failures.push(`${label}: files must include dist`);
  }
  for (const requiredFile of ['LICENSE', 'README.md']) {
    if (!existsSync(resolve(packageRoot, requiredFile))) {
      failures.push(`${label}: missing ${requiredFile}`);
    }
  }
  if (!String(manifest.repository?.url ?? '').includes('debug-diary-1/AetherUI')) {
    failures.push(`${label}: repository metadata points at the wrong source`);
  }

  const targets = new Set([
    manifest.main,
    manifest.module,
    manifest.types,
    ...collectTargets(manifest.exports),
  ]);
  for (const target of targets) {
    if (!target || target === './package.json' || target.includes('*')) continue;
    if (!existsSync(resolve(packageRoot, target)))
      failures.push(`${label}: missing package target ${target}`);
  }

  for (const declaration of collectFiles(resolve(packageRoot, 'dist')).filter((path) =>
    path.endsWith('.d.ts'),
  )) {
    const contents = readFileSync(declaration, 'utf8');
    if (/from\s+['"](?:\.\.\/)+[^'"]*\/src(?:\/|['"])/.test(contents)) {
      failures.push(`${label}: declaration imports unpublished workspace source`);
    }
  }
}

// The side menu: its own entry and the package's main entries carry the base only, and an
// optional part (`sidenav/flyout`, `sidenav/hover`, `sidenav/mega`, `sidenav/routing`, `sidenav/storage`) reaches a page through its own entry. The base has a size
// budget, so that it grows by a decision and not by accident.
{
  const dist = resolve(root, 'packages', 'core', 'dist');
  const reach = (entry) => {
    const seen = new Set();
    const stack = [resolve(dist, entry)];
    while (stack.length) {
      const file = stack.pop();
      if (seen.has(file) || !existsSync(file)) continue;
      seen.add(file);
      const imports =
        /(?:^|[\n;])\s*(?:import|export)\s*(?:[^'"()]*?\sfrom\s*)?["'](\.[^"']+)["']/g;
      for (const match of readFileSync(file, 'utf8').matchAll(imports))
        stack.push(resolve(dirname(file), match[1]));
    }
    return seen;
  };
  const parts = ['flyout', 'hover', 'mega', 'routing', 'storage'];
  for (const part of parts) {
    if (!existsSync(resolve(dist, 'sidenav', part, 'index.js')))
      failures.push(`@aetherui-kit/core: missing dist/sidenav/${part}/index.js`);
  }
  for (const entry of ['sidenav/index.js', 'index.js', 'define.js']) {
    for (const file of reach(entry)) {
      const inside = file.slice(dist.length + 1);
      if (parts.some((part) => inside.startsWith(`sidenav/${part}/`)))
        failures.push(`@aetherui-kit/core: ${entry} imports ${inside}; it is an optional part`);
    }
  }
  // Gzip of the modules an entry adds, without Lit and without what the base already has.
  const size = (files) =>
    gzipSync(Buffer.concat([...files].sort().map((file) => readFileSync(file)))).length;
  const base = reach('sidenav/index.js');
  const added = (part, has = base) =>
    new Set([...reach(`sidenav/${part}/index.js`)].filter((file) => !has.has(file)));
  const budgets = [
    ['sidenav', base, 9_300],
    ['sidenav/flyout', added('flyout'), 3_500],
    ['sidenav/hover', added('hover'), 3_000],
    // The wide panel brings the flyout; this is what it adds to a page that has the flyout.
    ['sidenav/mega', added('mega', reach('sidenav/flyout/index.js')), 3_000],
    ['sidenav/routing', added('routing'), 2_000],
    ['sidenav/storage', added('storage'), 1_500],
  ];
  for (const [name, files, budget] of budgets) {
    const bytes = size(files);
    if (bytes > budget)
      failures.push(
        `@aetherui-kit/core: ${name} is ${bytes} bytes gzip, over its budget of ${budget}`,
      );
  }
}

// The grid's entry points: `./core` is the element without optional features, and every file
// under `features/` adds one. A feature that the core entry imports is shipped to every page
// again, so the core's static imports may not reach a feature's own modules.
{
  const gridRoot = resolve(root, 'packages', 'grid');
  const dist = resolve(gridRoot, 'dist');
  const reach = (entry) => {
    const seen = new Set();
    const stack = [resolve(dist, entry)];
    while (stack.length) {
      const file = stack.pop();
      if (seen.has(file) || !existsSync(file)) continue;
      seen.add(file);
      const code = readFileSync(file, 'utf8');
      const imports =
        /(?:^|[\n;])\s*(?:import|export)\s*(?:[^'"()]*?\sfrom\s*)?["'](\.[^"']+)["']/g;
      for (const match of code.matchAll(imports)) stack.push(resolve(dirname(file), match[1]));
    }
    return seen;
  };
  const core = reach('core.js');
  if (core.size === 0) failures.push('@aetherui-kit/grid: missing dist/core.js');
  // Modules that belong to a feature. The list grows as more of the core is split off.
  const featureModules = [
    'advanced-filter',
    'busy',
    'charts',
    'column-groups',
    'column-menu',
    'component-parts',
    'components-layer',
    'context-find-notes',
    'context-menu',
    'detail',
    'editing',
    'editor-widgets',
    'export-csv',
    'export-writers',
    'filter-panel',
    'filter-row',
    'find',
    'formulas',
    'grouping',
    'notes',
    'pagination',
    'pdf',
    'pdf-font',
    'pinned-rows',
    'pipeline-aggregate',
    'pipeline-groups',
    'pipeline-pivot',
    'pivot',
    'ranges',
    'remote',
    'row-features',
    'row-transfer',
    'server-levels',
    'server-store',
    'sheet',
    'side-bar',
    'spans',
    'status-bar',
    'touch',
    'xlsx',
  ];
  for (const name of featureModules) {
    const file = resolve(dist, 'internal', `${name}.js`);
    if (!existsSync(file))
      failures.push(`@aetherui-kit/grid: no dist/internal/${name}.js; update featureModules`);
    else if (core.has(file))
      failures.push(`@aetherui-kit/grid: the core entry imports internal/${name}.js`);
  }
  // The writers of Excel and PDF files are loaded when a file is asked for: no entry reaches
  // them through static imports, and the module that loads them is in the package with them.
  const lazyModules = ['xlsx', 'pdf', 'pdf-font'];
  for (const entry of ['core.js', 'features/ranges.js', 'features/all.js', 'index.js']) {
    const reached = entry === 'core.js' ? core : reach(entry);
    for (const name of lazyModules) {
      if (reached.has(resolve(dist, 'internal', `${name}.js`)))
        failures.push(
          `@aetherui-kit/grid: ${entry} imports internal/${name}.js; it is loaded with import()`,
        );
    }
  }
  const writers = resolve(dist, 'internal', 'export-writers.js');
  const loader = existsSync(writers) ? readFileSync(writers, 'utf8') : '';
  for (const name of lazyModules) {
    if (!new RegExp(`import\\(\\s*["']\\./${name}\\.js["']\\s*\\)`).test(loader))
      failures.push(`@aetherui-kit/grid: internal/export-writers.js does not load ./${name}.js`);
  }
  for (const file of core) {
    if (file.startsWith(resolve(dist, 'features')))
      failures.push(`@aetherui-kit/grid: the core entry imports ${file.slice(dist.length + 1)}`);
  }
  // The stylesheet is split the same way: the core carries its own piece only, and every other
  // piece is registered by at least one feature entry.
  const stylesDirectory = resolve(dist, 'styles');
  const styleModules = existsSync(stylesDirectory)
    ? readdirSync(stylesDirectory).filter((file) => file.endsWith('.js'))
    : [];
  if (!styleModules.includes('core.js'))
    failures.push('@aetherui-kit/grid: missing dist/styles/core.js');
  const allFeatures = reach('features/all.js');
  for (const file of styleModules) {
    const module = resolve(stylesDirectory, file);
    if (file !== 'core.js' && core.has(module))
      failures.push(`@aetherui-kit/grid: the core entry imports styles/${file}`);
    if (!core.has(module) && !allFeatures.has(module))
      failures.push(`@aetherui-kit/grid: no entry registers styles/${file}`);
  }
  // And the message texts: the core carries its own, and some entry registers every other module.
  const messagesDirectory = resolve(dist, 'messages');
  const messageModules = existsSync(messagesDirectory)
    ? readdirSync(messagesDirectory).filter((file) => file.endsWith('.js'))
    : [];
  if (!messageModules.includes('core.js'))
    failures.push('@aetherui-kit/grid: missing dist/messages/core.js');
  for (const file of messageModules) {
    const module = resolve(messagesDirectory, file);
    if (file !== 'core.js' && core.has(module))
      failures.push(`@aetherui-kit/grid: the core entry imports messages/${file}`);
    if (!core.has(module) && !allFeatures.has(module))
      failures.push(`@aetherui-kit/grid: no entry registers messages/${file}`);
  }
  // Every feature entry is a public export, so the README names each one.
  const readme = readFileSync(resolve(gridRoot, 'README.md'), 'utf8');
  const featuresDirectory = resolve(dist, 'features');
  const features = existsSync(featuresDirectory)
    ? readdirSync(featuresDirectory).filter((file) => file.endsWith('.js'))
    : [];
  if (features.length === 0)
    failures.push('@aetherui-kit/grid: no feature entries in dist/features');
  for (const file of features) {
    const entry = `@aetherui-kit/grid/features/${file.slice(0, -3)}`;
    if (!readme.includes(entry))
      failures.push(`@aetherui-kit/grid: README does not document ${entry}`);
    if (!existsSync(resolve(featuresDirectory, `${file.slice(0, -3)}.d.ts`)))
      failures.push(`@aetherui-kit/grid: ${entry} has no declaration file`);
  }
}

if (failures.length) {
  failures.forEach((failure) => console.error(`FAIL ${failure}`));
  process.exit(1);
}

console.log(`Package checks passed: ${packageDirectories.length}/${packageDirectories.length}`);
