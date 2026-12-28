/**
 * Builds `themes.css`: the light theme on `:root` and the dark theme on
 * `:root[data-theme='dark']`, so a page loads one stylesheet and switches by attribute.
 *
 * `:where()` keeps the dark selector as specific as `:root`, so a page's own `:root` overrides
 * written after the import still win in both themes.
 */
const rootRule = /^:root \{$/m;
const minimalImport = /^@import '\.\/minimal\.css';\n/m;

export function combineThemes(light, dark) {
  for (const [name, css] of [
    ['light.css', light],
    ['dark.css', dark],
  ]) {
    if (css.match(/^:root \{$/gm)?.length !== 1 || !minimalImport.test(css)) {
      throw new Error(`${name}: expected one ":root {" rule and an import of minimal.css`);
    }
  }
  const scopedDark = dark
    .replace(minimalImport, '')
    .replace(rootRule, ":root:where([data-theme='dark']) {");
  return `${light.trimEnd()}\n\n${scopedDark.trimStart()}`;
}
