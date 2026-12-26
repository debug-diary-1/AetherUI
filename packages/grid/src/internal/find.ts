/** Context menu, find and notes slice: find in grid. (Being built.) */
import type { AeGridFind } from '../types.js';
import type { CellRef, Col, GridHost } from './contracts.js';

export interface FindPart {
  find: AeGridFind | null;
  step(direction: 1 | -1): void;
  open(): void;
  close(): void;
  connect(host: GridHost): void;
  disconnect(): void;
  keydown(event: KeyboardEvent, active: CellRef | null): boolean;
  afterPaint(): void;
  decorate(cell: HTMLElement, viewIndex: number, sourceIndex: number, col: Col, text: string): void;
}

export function findPart(): FindPart {
  return {
    find: null,
    step() {},
    open() {},
    close() {},
    connect() {},
    disconnect() {},
    keydown: () => false,
    afterPaint() {},
    decorate() {},
  };
}
