/**
 * The writers of Excel and PDF files, loaded when the first file of their kind is written: a
 * page that never exports one does not download them. A bundler makes a chunk of each `import()`.
 */

/**
 * A module that is loaded on first use. Calls made while it loads share that one load; a load
 * that failed is forgotten, so the next call tries again (the page may have been offline).
 * `ready()` is the module once it is there, so that a caller need not wait a turn for it.
 */
export interface Lazy<T> {
  load(): Promise<T>;
  ready(): T | undefined;
}

export function lazy<T>(load: () => Promise<T>, what: string): Lazy<T> {
  let loaded: T | undefined;
  let loading: Promise<T> | null = null;
  return {
    ready: () => loaded,
    load() {
      if (loaded !== undefined) return Promise.resolve(loaded);
      loading ??= load().then(
        (module) => {
          loading = null;
          loaded = module;
          return module;
        },
        (error: unknown) => {
          loading = null;
          throw new Error(`[ae-grid] ${what} could not be loaded: ${String(error)}`, {
            cause: error,
          });
        },
      );
      return loading;
    },
  };
}

export const xlsxWriter = lazy(() => import('./xlsx.js'), 'the Excel export');

export const pdfWriter = lazy(async () => {
  const [pdf, font] = await Promise.all([import('./pdf.js'), import('./pdf-font.js')]);
  return { ...pdf, PdfFont: font.PdfFont };
}, 'the PDF export');
