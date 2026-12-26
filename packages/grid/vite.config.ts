import { defineConfig } from 'vite';
import { resolve } from 'path';
import dts from 'unplugin-dts/vite';

export default defineConfig({
  build: {
    lib: {
      entry: {
        index: resolve(import.meta.dirname, 'src/index.ts'),
        define: resolve(import.meta.dirname, 'src/define.ts'),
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
