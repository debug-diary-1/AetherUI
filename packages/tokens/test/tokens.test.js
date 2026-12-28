import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';

const packageRoot = new URL('../', import.meta.url);
const { tokens } = await import('../src/index.ts');

test('JavaScript tokens use namespaced CSS custom properties with fallbacks', () => {
  const values = [
    ...Object.values(tokens.colors),
    ...Object.values(tokens.spacing),
    tokens.typography.fontFamily,
    ...Object.values(tokens.typography.fontSize),
    ...Object.values(tokens.borderRadius),
    ...Object.values(tokens.shadows),
    ...Object.values(tokens.transitions),
  ];

  assert.ok(values.length > 20);
  for (const value of values) {
    assert.match(value, /^var\(--ae-[\w-]+, .+\)$/);
  }
});

test('light and dark themes contain the public component token families', async () => {
  const [light, dark] = await Promise.all(
    ['light.css', 'dark.css'].map((name) => readFile(new URL(`src/${name}`, packageRoot), 'utf8')),
  );
  const requiredFamilies = [
    'button',
    'accordion',
    'checkbox',
    'radio',
    'dropdown',
    'modal',
    'alert',
    'toast',
  ];

  for (const family of requiredFamilies) {
    assert.match(light, new RegExp(`--ae-${family}-`));
    assert.match(dark, new RegExp(`--ae-${family}-`));
  }
});

test('the package exports both supported full themes', async () => {
  const manifest = JSON.parse(await readFile(new URL('package.json', packageRoot), 'utf8'));

  assert.equal(manifest.exports['./light.css'].import, './dist/light.css');
  assert.equal(manifest.exports['./dark.css'].import, './dist/dark.css');
});

const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5]
    .map((start) => Number.parseInt(hex.slice(start, start + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (a, b) => {
  const [light, dark] = [luminance(a), luminance(b)].toSorted((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};

const readTheme = async (name) => {
  const values = {};
  for (const file of ['minimal.css', name]) {
    const css = await readFile(new URL(`src/${file}`, packageRoot), 'utf8');
    for (const [, key, value] of css.matchAll(/^\s*(--ae-[\w-]+):\s*([^;]+);/gm)) {
      values[key] = value.trim();
    }
  }
  const resolve = (key) => {
    const value = values[key];
    assert.ok(value, `${key} is not defined in ${name}`);
    const reference = value.match(/^var\((--ae-[\w-]+)\)$/);
    if (reference) return resolve(reference[1]);
    return value === 'white' ? '#ffffff' : value;
  };
  return resolve;
};

for (const theme of ['light.css', 'dark.css']) {
  test(`${theme} text tokens meet a 4.5:1 contrast ratio`, async () => {
    const token = await readTheme(theme);
    const badges = ['primary', 'secondary', 'success', 'warning', 'danger', 'error', 'info'];
    const pairs = [
      ...badges.map((name) => [`--ae-badge-color-${name}`, `--ae-badge-bg-${name}`]),
      ...badges
        .filter((name) => name !== 'danger')
        .map((name) => [`--ae-badge-color-${name}-outline`, '--ae-bg-primary']),
      ['--ae-pagination-color-active', '--ae-pagination-bg-active'],
      ['--ae-treeview-row-selected-fg', '--ae-treeview-row-selected-bg'],
      ['--ae-autocomplete-text-color', '--ae-autocomplete-background'],
      ['--ae-autocomplete-dropdown-text-color', '--ae-autocomplete-dropdown-background'],
      ['--ae-autocomplete-highlight-text-color', '--ae-autocomplete-highlight-background'],
      ['--ae-autocomplete-match-text-color', '--ae-autocomplete-dropdown-background'],
      ['--ae-autocomplete-match-text-color', '--ae-autocomplete-highlight-background'],
      ['--ae-autocomplete-group-text-color', '--ae-autocomplete-group-background'],
      ['--ae-autocomplete-empty-text-color', '--ae-autocomplete-dropdown-background'],
    ];
    const failures = [];
    for (const [foreground, background] of pairs) {
      try {
        const ratio = contrast(token(foreground), token(background));
        if (ratio < 4.5) failures.push(`${foreground} on ${background}: ${ratio.toFixed(2)}`);
      } catch (error) {
        failures.push(error.message);
      }
    }
    assert.deepEqual(failures, []);
  });
}

// Names a component reads without a fallback but that a theme may leave unset.
const optionalTokens = new Set([
  '--ae-grid-tone-positive-fg',
  '--ae-grid-tone-negative-fg',
  '--ae-grid-tone-warning-fg',
  '--ae-grid-tone-info-fg',
]);

const sourceFiles = async (directory) => {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) => {
      const url = new URL(`${entry.name}${entry.isDirectory() ? '/' : ''}`, directory);
      if (entry.isDirectory()) {
        return /^(node_modules|dist|__tests__|test|demos|test-utils)$/.test(entry.name)
          ? []
          : sourceFiles(url);
      }
      return entry.name.endsWith('.ts') && !/\.(test|spec|stories|d)\.ts$/.test(entry.name)
        ? [url]
        : [];
    }),
  );
  return nested.flat();
};

const definedTokens = (cssText) =>
  new Set([...cssText.matchAll(/(--ae-[\w-]+)\s*:/g)].map((match) => match[1]));

test('light and dark themes define every token a component reads without a fallback', async () => {
  const [minimal, light, dark] = await Promise.all(
    ['minimal.css', 'light.css', 'dark.css'].map((name) =>
      readFile(new URL(`src/${name}`, packageRoot), 'utf8'),
    ),
  );
  const themes = {
    light: definedTokens(minimal + light),
    dark: definedTokens(minimal + dark),
  };
  const files = (
    await Promise.all(
      ['core', 'accordion', 'grid'].map((name) =>
        sourceFiles(new URL(`../${name}/src/`, packageRoot)),
      ),
    )
  ).flat();
  assert.ok(files.length > 50);

  const missing = [];
  let checked = 0;
  for (const file of files) {
    const source = await readFile(file, 'utf8');
    const ownTokens = definedTokens(source);
    for (const [, name, hasFallback] of source.matchAll(/var\(\s*(--ae-[\w-]+)\s*(,)?/g)) {
      if (hasFallback || ownTokens.has(name) || optionalTokens.has(name)) continue;
      checked += 1;
      for (const [theme, tokens] of Object.entries(themes)) {
        if (!tokens.has(name)) {
          missing.push(`${theme}: ${name} (${file.pathname.split('/packages/')[1]})`);
        }
      }
    }
  }

  assert.ok(checked > 200);
  assert.deepEqual([...new Set(missing)], []);
});

test('themes.css holds light on :root and dark under data-theme="dark"', async () => {
  const { combineThemes } = await import('../scripts/combine-themes.mjs');
  const [light, dark] = await Promise.all(
    ['light.css', 'dark.css'].map((name) => readFile(new URL(`src/${name}`, packageRoot), 'utf8')),
  );
  const combined = combineThemes(light, dark);
  const [lightPart, darkPart] = combined.split(":root:where([data-theme='dark']) {");

  assert.equal(combined.match(/@import/g).length, 1);
  assert.equal(combined.match(/^:root \{$/gm).length, 1);
  assert.deepEqual(definedTokens(lightPart), definedTokens(light));
  assert.deepEqual(definedTokens(darkPart), definedTokens(dark));
  assert.throws(() => combineThemes(light, dark.replace(':root {', 'html {')));

  // The same files with LF and with CRLF line endings, whichever this checkout has.
  const lf = (css) => css.replaceAll('\r\n', '\n');
  const crlf = (css) => lf(css).replaceAll('\n', '\r\n');
  const fromLf = combineThemes(lf(light), lf(dark));
  assert.equal(lf(combined), fromLf);
  assert.equal(lf(combineThemes(crlf(light), crlf(dark))), fromLf);

  const manifest = JSON.parse(await readFile(new URL('package.json', packageRoot), 'utf8'));
  assert.equal(manifest.exports['./themes.css'].import, './dist/themes.css');
});
