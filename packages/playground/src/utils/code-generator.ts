import { ComponentConfig, CSSVariable } from '../data/component-configs';

export interface GeneratedCode {
  html: string;
  css: string;
  react: string;
  vue: string;
  fullExample: string;
}

export function generateCSS(component: ComponentConfig, values: Record<string, string>): string {
  const cssVars = component.cssVariables
    .map((variable) => {
      const value = values[variable.name] || variable.default;
      const finalValue = variable.unit ? `${value}${variable.unit}` : value;
      return `  ${variable.name}: ${finalValue};`;
    })
    .join('\n');

  return `/* Custom styles for ${component.name} */\n${component.tag} {\n${cssVars}\n}`;
}

function getMarkup(component: ComponentConfig, selectedVariant?: string): string {
  if (selectedVariant) {
    const variant = component.variants?.find((v) => v.name === selectedVariant);
    if (variant) return variant.html;
  }
  return component.defaultHtml;
}

const indent = (code: string, spaces: number) =>
  code
    .split('\n')
    .map((line) => (line ? ' '.repeat(spaces) + line : line))
    .join('\n');

/** Registration code: core's components, plus the component's own package when it has one. */
function registration(component: ComponentConfig): string {
  const core = `import { defineAll } from '@aetherui-kit/core';`;
  return component.registerImport ? `${core}\n${component.registerImport}` : core;
}

export function generateHTML(component: ComponentConfig, selectedVariant?: string): string {
  const html = getMarkup(component, selectedVariant);
  if (!component.script) return html;
  // Properties such as a grid's columns and rows are assigned from a script.
  return `${html}

<script type="module">
${indent(`${registration(component)}\ndefineAll();\n\n${component.script}`, 2)}
</script>`;
}

export function generateReact(
  component: ComponentConfig,
  values: Record<string, string>,
  selectedVariant?: string,
): string {
  const html = getMarkup(component, selectedVariant);

  const styleObj = component.cssVariables
    .map((v) => {
      const val = values[v.name] || v.default;
      const finalVal = v.unit ? `${val}${v.unit}` : val;
      return `    '${v.name}': '${finalVal}'`;
    })
    .join(',\n');

  const effect = component.script
    ? `useEffect(() => {
    defineAll();

${indent(component.script, 4)}
  }, []);`
    : `useEffect(() => { defineAll(); }, []);`;

  return `import { useEffect } from 'react';
${registration(component)}

export default function ${component.name}Example() {
  ${effect}

  const style = {
${styleObj}
  };

  return (
    <div style={style}>
      ${html.split('\n').join('\n      ')}
    </div>
  );
}`;
}

export function generateVue(
  component: ComponentConfig,
  values: Record<string, string>,
  selectedVariant?: string,
): string {
  const html = getMarkup(component, selectedVariant);
  const mounted = component.script
    ? `onMounted(() => {
  defineAll();

${indent(component.script, 2)}
});`
    : `onMounted(() => { defineAll(); });`;

  return `<template>
  <div class="${component.tag}-wrapper">
    ${html.split('\n').join('\n    ')}
  </div>
</template>

<script setup>
import { onMounted } from 'vue';
${registration(component)}

${mounted}
</script>

<style scoped>
.${component.tag}-wrapper {
${component.cssVariables
  .map((v) => {
    const val = values[v.name] || v.default;
    const finalVal = v.unit ? `${val}${v.unit}` : val;
    return `  ${v.name}: ${finalVal};`;
  })
  .join('\n')}
}
</style>`;
}

export function generateFullExample(
  component: ComponentConfig,
  values: Record<string, string>,
  selectedVariant?: string,
): string {
  const html = getMarkup(component, selectedVariant);
  const css = generateCSS(component, values);
  const script = component.script
    ? `

  <script type="module">
${indent(component.script, 4)}
  </script>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${component.name} Example - AetherUI</title>

  <!-- AetherUI Core -->
  <script type="module">
${indent(registration(component), 4)}
    defineAll();
  </script>

  <style>
    /* Base styles */
    :root {
      color-scheme: dark;
    }

    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: #0f0f0f;
      color: #f5f5f5;
      padding: 2rem;
      margin: 0;
    }

${css
  .split('\n')
  .map((line) => '    ' + line)
  .join('\n')}
  </style>
</head>
<body>
  ${html
    .split('\n')
    .map((line, i) => (i === 0 ? line : '  ' + line))
    .join('\n')}${script}
</body>
</html>`;
}

export function generateCode(
  component: ComponentConfig,
  values: Record<string, string>,
  selectedVariant?: string,
): GeneratedCode {
  return {
    html: generateHTML(component, selectedVariant),
    css: generateCSS(component, values),
    react: generateReact(component, values, selectedVariant),
    vue: generateVue(component, values, selectedVariant),
    fullExample: generateFullExample(component, values, selectedVariant),
  };
}

export function formatVariableValue(variable: CSSVariable, value: string): string {
  if (variable.unit) return `${value}${variable.unit}`;
  return value;
}

export function parseVariableValue(variable: CSSVariable, value: string): string {
  if (variable.unit && value.endsWith(variable.unit)) {
    return value.slice(0, -variable.unit.length);
  }
  return value;
}
