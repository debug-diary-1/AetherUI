import { defineConfig } from 'vite';
import { resolve } from 'path';
import dts from 'unplugin-dts/vite';

export default defineConfig({
  build: {
    lib: {
      entry: {
        index: resolve(import.meta.dirname, 'src/index.ts'),
        // The Lit integration is an entry of its own, so the router itself imports no Lit.
        lit: resolve(import.meta.dirname, 'src/lit.ts'),
      },
      formats: ['es'],
    },
    rolldownOptions: {
      external: [/^lit/],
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
