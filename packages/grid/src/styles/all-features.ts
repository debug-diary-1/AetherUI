/**
 * The styles of every feature, for the entry that loads them all (`features/all.ts`). Imported
 * first there, it also keeps the rules next to each other in a bundle, where they compress
 * better than scattered between the features' code. A new module in this folder is added here.
 */
import type { StyleSegment } from '../internal/style-registry.js';
import { advancedFilterStyles } from './advanced-filter.js';
import { busyStyles } from './busy.js';
import { chromeStyles } from './chrome.js';
import { columnMenuStyles } from './column-menu.js';
import { componentsStyles } from './components.js';
import { customSlotsStyles } from './custom-slots.js';
import { detailStyles } from './detail.js';
import { editorsStyles } from './editors.js';
import { fillStyles } from './fill.js';
import { findNotesStyles } from './find-notes.js';
import { groupPinsStyles } from './group-pins.js';
import { groupRowsStyles } from './group-rows.js';
import { headerGroupsStyles } from './header-groups.js';
import { menuStyles } from './menu.js';
import { noteMarksStyles } from './note-marks.js';
import { pagerStyles } from './pager.js';
import { pinnedRowsStyles } from './pinned-rows.js';
import { popupStyles } from './popup.js';
import { popupControlsStyles } from './popup-controls.js';
import { popupInputStyles } from './popup-input.js';
import { rangeMarksStyles } from './range-marks.js';
import { rangesStyles } from './ranges.js';
import { remoteStyles } from './remote.js';
import { rowDragStyles } from './row-drag.js';
import { rowDragHandleStyles } from './row-drag-handle.js';
import { sideBarStyles } from './side-bar.js';
import { statusBarStyles } from './status-bar.js';
import { statusFrameStyles } from './status-frame.js';
import { touchStyles } from './touch.js';

export const featureStyles: readonly StyleSegment[] = [
  ...advancedFilterStyles,
  ...busyStyles,
  ...chromeStyles,
  ...columnMenuStyles,
  ...componentsStyles,
  ...customSlotsStyles,
  ...detailStyles,
  ...editorsStyles,
  ...fillStyles,
  ...findNotesStyles,
  ...groupPinsStyles,
  ...groupRowsStyles,
  ...headerGroupsStyles,
  ...menuStyles,
  ...noteMarksStyles,
  ...pagerStyles,
  ...pinnedRowsStyles,
  ...popupStyles,
  ...popupControlsStyles,
  ...popupInputStyles,
  ...rangeMarksStyles,
  ...rangesStyles,
  ...remoteStyles,
  ...rowDragStyles,
  ...rowDragHandleStyles,
  ...sideBarStyles,
  ...statusBarStyles,
  ...statusFrameStyles,
  ...touchStyles,
];
