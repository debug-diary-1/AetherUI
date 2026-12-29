/**
 * The limits of the Excel and PDF files that the grid needs before such a file is asked for:
 * they stay with the modules that plan an export, while the writers (`xlsx.ts`, `pdf.ts`,
 * `pdf-font.ts`) are loaded when the first file of their kind is written.
 */

/** Deepest outline level a worksheet row can have. */
export const XLSX_MAX_OUTLINE = 7;

/**
 * Pages a file holds unless `maxPages` asks for more. A PDF is read and printed: a file of tens
 * of thousands of pages is tens of megabytes and many seconds of work that nobody asked for by
 * choosing "PDF" in a menu over a large table.
 */
export const PDF_DEFAULT_MAX_PAGES = 2000;
