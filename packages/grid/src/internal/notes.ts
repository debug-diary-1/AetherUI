/** Context menu, find and notes slice: cell notes. (Being built.) */
import type { AeGridNote } from '../types.js';
import type { CellRef, Col, GridHost } from './contracts.js';
import type { MenuNotes } from './context-menu.js';

export interface NotesPart extends MenuNotes {
  list: AeGridNote[];
  close(): void;
  connect(host: GridHost): void;
  disconnect(): void;
  keydown(event: KeyboardEvent, active: CellRef | null): boolean;
  afterPaint(): void;
  decorate(cell: HTMLElement, viewIndex: number, sourceIndex: number, col: Col): void;
}

export function notesPart(): NotesPart {
  return {
    list: [],
    close() {},
    connect() {},
    disconnect() {},
    keydown: () => false,
    afterPaint() {},
    decorate() {},
    has: () => false,
    show: () => false,
    edit: () => false,
    remove: () => false,
  };
}
