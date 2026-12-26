/**
 * Context menu, find and notes slice: one layer made of three parts (the cell context menu, find
 * in grid, cell notes). They share one place in `layerFactories` and one cell decorator; each
 * part is its own module. See INTERNALS.md, "Context menu, find and notes".
 */
import { contextMenuPart } from './context-menu.js';
import type { ContextMenuPart } from './context-menu.js';
import type { CellRef, GridHost, GridLayer, RenderWindow } from './contracts.js';
import { findPart } from './find.js';
import type { FindPart } from './find.js';
import { notesPart } from './notes.js';
import type { NotesPart } from './notes.js';

/** What the element reaches the parts through. */
export interface ContextFindNotesLayer extends GridLayer {
  readonly menu: ContextMenuPart;
  readonly finder: FindPart;
  readonly notes: NotesPart;
}

export function contextFindNotesLayer(): ContextFindNotesLayer {
  const notes = notesPart();
  const menu = contextMenuPart(notes);
  const finder = findPart();
  return {
    name: 'context-find-notes',
    menu,
    finder,
    notes,

    connect(host: GridHost) {
      // One decorator for both: find marks first (they rebuild the text), then the note marker.
      host.addCellDecor((cell, viewIndex, sourceIndex, col, text) => {
        finder.decorate(cell, viewIndex, sourceIndex, col, text);
        notes.decorate(cell, viewIndex, sourceIndex, col);
      });
      notes.connect(host);
      menu.connect(host);
      finder.connect(host);
    },

    disconnect() {
      notes.disconnect();
      menu.disconnect();
      finder.disconnect();
    },

    keydown(event: KeyboardEvent, active: CellRef | null): boolean {
      // Narrowest first: Escape for a note that shows and Shift+F2, the menu chords on a body
      // cell, then find (Ctrl/⌘+F, F3).
      return (
        notes.keydown(event, active) || menu.keydown(event, active) || finder.keydown(event, active)
      );
    },

    // Escape for an export from the menu, then for the find bar: only when no layer took the
    // key (a tooltip, a cell range).
    fallbackKey(event: KeyboardEvent): boolean {
      return menu.fallbackKey(event) || finder.fallbackKey(event);
    },

    afterPaint(window: RenderWindow) {
      menu.afterPaint(window);
      finder.afterPaint();
      notes.afterPaint();
    },
  };
}
