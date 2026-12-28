import { defineConfig } from 'vite';
import { readdirSync } from 'fs';
import { resolve } from 'path';
import dts from 'unplugin-dts/vite';

export default defineConfig({
  build: {
    lib: {
      entry: {
        index: resolve(import.meta.dirname, 'src/index.ts'),
        define: resolve(import.meta.dirname, 'src/define.ts'),
        core: resolve(import.meta.dirname, 'src/core.ts'),
        // One entry per feature: `@aetherui-kit/grid/features/<name>`.
        ...Object.fromEntries(
          readdirSync(resolve(import.meta.dirname, 'src/features')).map((file) => [
            `features/${file.replace(/\.ts$/, '')}`,
            resolve(import.meta.dirname, 'src/features', file),
          ]),
        ),
      },
      formats: ['es'],
    },
    rolldownOptions: {
      external: [/^lit/],
      output: {
        preserveModules: true,
      },
    },
    target: 'es2022',
    outDir: 'dist',
  },
  plugins: [
    dts({
      entryRoot: 'src',
      outDirs: 'dist',
    }),
  ],
});
