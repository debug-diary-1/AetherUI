/**
 * The messages of every feature, for the entry that loads them all (`features/all.ts`), and
 * for the type of a message key, which names the texts of features that are not loaded too.
 * A new module in this folder is added here.
 */
import { advancedFilterMessages } from './advanced-filter.js';
import { aggregatesMessages } from './aggregates.js';
import { chartMenuMessages } from './chart-menu.js';
import { chartsMessages } from './charts.js';
import { columnActionsMessages } from './column-actions.js';
import { columnMenuMessages } from './column-menu.js';
import { columnVisibilityMessages } from './column-visibility.js';
import { contextFindNotesMessages } from './context-find-notes.js';
import { detailMessages } from './detail.js';
import { editingMessages } from './editing.js';
import { filtersMessages } from './filters.js';
import { formulasMessages } from './formulas.js';
import { groupsMessages } from './groups.js';
import { pagerMessages } from './pager.js';
import { pivotMessages } from './pivot.js';
import { rangesMessages } from './ranges.js';
import { remoteMessages } from './remote.js';
import { rowDragMessages } from './row-drag.js';
import { rowFeaturesMessages } from './row-features.js';
import { sheetMessages } from './sheet.js';
import { sideBarMessages } from './side-bar.js';
import { statusBarMessages } from './status-bar.js';

export const featureMessages = {
  ...advancedFilterMessages,
  ...aggregatesMessages,
  ...chartMenuMessages,
  ...chartsMessages,
  ...columnActionsMessages,
  ...columnMenuMessages,
  ...columnVisibilityMessages,
  ...contextFindNotesMessages,
  ...detailMessages,
  ...editingMessages,
  ...filtersMessages,
  ...formulasMessages,
  ...groupsMessages,
  ...pagerMessages,
  ...pivotMessages,
  ...rangesMessages,
  ...remoteMessages,
  ...rowDragMessages,
  ...rowFeaturesMessages,
  ...sheetMessages,
  ...sideBarMessages,
  ...statusBarMessages,
} as const;
