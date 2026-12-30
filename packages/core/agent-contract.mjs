/**
 * What a model-written document (`@aetherui-kit/agent`) may set on the core elements whose
 * properties take structured JSON, a regular expression or a number.
 *
 * The catalog's type text (`SelectOption[]`, `TreeNode[]`) only says that the value is a list.
 * These components read fields of each entry and write them into templates and attributes, so
 * an entry of the wrong shape (a number, null, an object where text is expected) raised an
 * error in the page. The schemas here give every entry a shape: the fields the component's
 * TypeScript type declares, text where it shows text.
 *
 * An entry may carry other fields as well, as it could before these schemas existed; the
 * components do not read them. They hold text, numbers, booleans or null, never a list or an
 * object, so nothing nested reaches a template.
 *
 * The limits are those of a document before these schemas existed (10,000 entries in a list)
 * or wider; they are not limits of the components, which a host may hand any amount of data.
 *
 * Every numeric property has a range. Where the element itself holds a number to a range (the
 * siblings and pages of `ae-pagination`, the delays of `ae-toast` and `ae-tooltip`), the range
 * here is the same, so a document that passes is drawn as written. Elsewhere the number goes to
 * the browser as it is (a length, a distance, a bound of a native input) and the range is far
 * wider than any use: it keeps a document from holding a number that only a mistake produces.
 * A count is a whole number.
 */

export const limits = {
  /** Entries in an option list, and nodes in a tree in all. */
  maxOptions: 10_000,
  /** Characters in a label or other text shown for one entry. */
  maxOptionTextLength: 2000,
  /** Characters in the id or value of an entry. */
  maxOptionIdLength: 200,
  /** Keys of one entry, and of an autocomplete option's `data`. */
  maxEntryKeys: 1000,
  /** Levels of nodes in a tree. */
  maxTreeDepth: 16,
  /** Characters in a validation pattern. */
  maxPatternLength: 256,
  /** Characters in the `value` or `defaultValue` of a text input that also sets `pattern`. */
  maxPatternSubjectLength: 256,
  /** The largest `siblingCount` `ae-pagination` takes (`MAX_SIBLING_COUNT`); it draws 25 entries at most. */
  maxSiblingCount: 10,
  /** Pages of `ae-pagination`: the largest whole number that is exact (`MAX_TOTAL_PAGES`). */
  maxPages: 9_007_199_254_740_991,
  /** Milliseconds of a toast's duration or a tooltip's delay: what a browser timer keeps (`MAX_TIMER_DELAY`). */
  maxDelay: 2_147_483_647,
  /** Characters typed before `ae-autocomplete` suggests. */
  maxMinChars: 1000,
  /** `minlength` and `maxlength` of a text control. */
  maxTextLengthBound: 1_000_000,
  /** Visible rows of `ae-textarea`. */
  maxTextareaRows: 1000,
  /** `min`, `max`, `step` of a number input and `value`, `max` of `ae-progress`, either side of zero. */
  maxNumber: 1e15,
  /** Pixels of a popover's `offset`, either side of zero. */
  maxOffset: 10_000,
  /** Pixels `ae-treeview` indents each level. */
  maxIndentSize: 1000,
  /** Entries of `ae-sidenav` on all levels together: more than anyone reads in a menu. */
  maxSidenavItems: 200,
  /** Levels of `ae-sidenav` entries: an item, its children, and theirs. The element reads no more. */
  maxSidenavDepth: 3,
  /** Children of one `ae-sidenav` entry. */
  maxSidenavChildren: 50,
  /** Characters in the icon of an `ae-sidenav` entry: the path data of a detailed icon. */
  maxIconLength: 4000,
  /** Files `ae-file-picker` may be told to hold (`maxFiles`). */
  maxFileCount: 10_000,
};

/** A whole number from `minimum` to `maximum`. */
const count = (minimum, maximum) => ({ type: 'integer', minimum, maximum });
/** A number from `minimum` to `maximum`. */
const amount = (minimum, maximum) => ({ type: 'number', minimum, maximum });
const thousands = (value) => value.toLocaleString('en-US');
const length = count(0, limits.maxTextLengthBound);
const delay = amount(0, limits.maxDelay);
const outOfRange =
  'A number outside its range is rejected (`limit-exceeded`), and a fraction where a whole number is expected is rejected (`invalid-property`).';

const label = { type: 'string', maxLength: limits.maxOptionTextLength };
const id = { type: 'string', maxLength: limits.maxOptionIdLength };
const flag = { type: 'boolean' };
/** A field the component does not read: plain data that travels with the entry. */
const extra = {
  type: ['string', 'number', 'boolean', 'null'],
  maxLength: limits.maxOptionTextLength,
};
/** An entry with the fields its component reads, and plain extra fields. */
const entry = (required, properties) => ({
  type: 'object',
  required,
  properties,
  maxProperties: limits.maxEntryKeys,
  propertyNames: { maxLength: limits.maxOptionIdLength },
  additionalProperties: extra,
});

const optionList = (shape) => ({
  type: 'array',
  maxItems: limits.maxOptions,
  items: {
    ...shape,
    type: ['string', 'object'],
    // A plain string is an entry too: its own id and label.
    maxLength: limits.maxOptionTextLength,
  },
});

const autocompleteOption = entry(['id', 'text'], {
  id: { type: ['string', 'number'], maxLength: limits.maxOptionIdLength },
  text: label,
  group: label,
  disabled: flag,
  // Extra data travels with the option into `ae-autocomplete-select`; it is not shown.
  data: {
    type: 'object',
    maxProperties: limits.maxEntryKeys,
    propertyNames: { maxLength: limits.maxOptionIdLength },
    additionalProperties: extra,
  },
});

const comboItem = entry(['id', 'label'], { id, label, disabled: flag });

const selectOption = entry(['value', 'label'], {
  value: id,
  label,
  disabled: flag,
  selected: flag,
});

/** A tree node; the schema is written out level by level because it has no recursion. */
const treeNodeAt = (level) =>
  entry(['id', 'label'], {
    id,
    label,
    disabled: flag,
    // Text only: a document cannot hand the tree a template.
    icon: { type: 'string', maxLength: limits.maxOptionIdLength },
    // Below the last level a node has no `children` field, and an extra field is never a list.
    ...(level < limits.maxTreeDepth
      ? { children: { type: 'array', maxItems: limits.maxOptions, items: treeNodeAt(level + 1) } }
      : {}),
  });

/**
 * An entry of `ae-sidenav`. The object is closed, because the element reads more than a document
 * may set. An icon is text only: the element also takes an image address, and a page must not
 * fetch an address a model wrote.
 */
const linkReason =
  'A menu in a document does not lead anywhere by itself; map `ae-sidenav-select` to an action, whose detail has the `id` of the chosen item.';
/** Written out level by level: the schema has no recursion, and the last level has no children. */
const panelReason =
  'Panels beside the menu are a feature the page loads; in a document the children of an item open in place.';
const sidenavItemAt = (level) => ({
  type: 'object',
  required: ['id', 'label'],
  properties: {
    // Text, as the element reads it, and used once in the whole menu.
    id: {
      type: 'string',
      minLength: 1,
      maxLength: limits.maxOptionIdLength,
      'x-defines': 'sidenav-item',
    },
    label,
    icon: { type: 'string', maxLength: limits.maxIconLength },
    badge: { type: ['string', 'number'], maxLength: limits.maxOptionIdLength },
    disabled: flag,
    // The first level only: the element does not read them below it.
    ...(level === 1 ? { group: label, placement: { type: 'string', enum: ['start', 'end'] } } : {}),
    ...(level < limits.maxSidenavDepth
      ? {
          defaultExpanded: flag,
          children: {
            type: 'array',
            maxItems: limits.maxSidenavChildren,
            items: sidenavItemAt(level + 1),
          },
        }
      : {}),
  },
  additionalProperties: false,
  'x-refusedKeys': {
    href: linkReason,
    target: linkReason,
    display: panelReason,
    columns: panelReason,
    filter: panelReason,
    filterTexts: panelReason,
    ...(level === 1
      ? {}
      : {
          group: 'Only an item of the first level has a `group`.',
          placement: 'Only an item of the first level has a `placement`.',
        }),
    ...(level < limits.maxSidenavDepth
      ? {}
      : {
          children: `A menu has at most ${limits.maxSidenavDepth} levels; this item is on the last one.`,
          defaultExpanded: 'An item of the last level has no children to show.',
        }),
  },
});

const listNotes = (name, shape) => [
  `\`${name}\` is a list of at most ${limits.maxOptions.toLocaleString('en-US')} entries: ${shape}. Text is text: a number, null, a list or an object where text is expected is rejected (\`invalid-property\`). An entry may carry other fields; they hold text, a number, a boolean or null, never a list or an object.`,
];

export default [
  {
    tagName: 'ae-button',
    limits,
    /**
     * A button of a document reports a click as an action and does nothing else. With a `type`
     * it would submit or reset a form of the page around it without the page's action handler.
     */
    hostOnly: {
      type: 'A button in a document does not submit or reset a form of the page; map its `ae-button-click` to an action instead.',
    },
    notes: [
      'A button reports its click as an action (`ae-button-click`). It cannot submit or reset a form of the page: `type` is rejected (`unknown-property`).',
    ],
  },
  {
    tagName: 'ae-autocomplete',
    limits,
    properties: {
      options: optionList(autocompleteOption),
      // The list holds no more entries than this, so a larger limit would change nothing.
      maxItems: count(0, limits.maxOptions),
      minChars: count(0, limits.maxMinChars),
    },
    notes: [
      ...listNotes(
        'options',
        'plain strings, or objects `{ id, text, group?, disabled?, data? }` where `id` is text or a number and `data` holds strings, numbers, booleans or nulls by key',
      ),
      `\`maxItems\` is a whole number from 0 to ${thousands(limits.maxOptions)} (the most entries \`options\` holds) and \`minChars\` a whole number from 0 to ${thousands(limits.maxMinChars)}. ${outOfRange}`,
    ],
  },
  {
    tagName: 'ae-combo',
    limits,
    properties: { items: optionList(comboItem) },
    notes: listNotes('items', 'plain strings, or objects `{ id, label, disabled? }`'),
  },
  {
    tagName: 'ae-select',
    limits,
    properties: { options: { type: 'array', maxItems: limits.maxOptions, items: selectOption } },
    notes: listNotes('options', 'objects `{ value, label, disabled?, selected? }`'),
  },
  {
    tagName: 'ae-treeview',
    limits,
    properties: {
      data: {
        type: 'array',
        maxItems: limits.maxOptions,
        'x-maxObjects': limits.maxOptions,
        items: treeNodeAt(1),
      },
      indentSize: amount(0, limits.maxIndentSize),
    },
    notes: [
      ...listNotes(
        'data',
        'nodes `{ id, label, children?, disabled?, icon? }` with `icon` as text',
      ),
      `A tree has at most ${limits.maxOptions.toLocaleString('en-US')} nodes in all and ${limits.maxTreeDepth} levels.`,
      `\`indentSize\` is a number of pixels from 0 to ${thousands(limits.maxIndentSize)}. ${outOfRange}`,
    ],
  },
  {
    tagName: 'ae-input',
    limits,
    /**
     * Enter in an input the page wrote submits its form. In a document it must not: the page
     * around it may hold a form, and submitting it is the page's decision.
     */
    hostOnly: {
      noSubmitOnEnter:
        'It is always on for an input in a document: Enter there never submits a form of the page.',
    },
    hostValues: { noSubmitOnEnter: true },
    properties: {
      pattern: { type: 'string', maxLength: limits.maxPatternLength, 'x-safePattern': 'input' },
      minlength: length,
      maxlength: length,
      min: amount(-limits.maxNumber, limits.maxNumber),
      max: amount(-limits.maxNumber, limits.maxNumber),
      step: { type: 'number', exclusiveMinimum: 0, maximum: limits.maxNumber },
    },
    /**
     * The browser checks `value` against `pattern` when the input is drawn. The pattern screen
     * bounds the work for short text, so text a document supplies next to a pattern is short.
     */
    textLimits: [
      { property: 'value', when: 'pattern', maxLength: limits.maxPatternSubjectLength },
      // The input shows its default value when it has no value, and checks it the same way.
      { property: 'defaultValue', when: 'pattern', maxLength: limits.maxPatternSubjectLength },
    ],
    notes: [
      `\`pattern\` is a regular expression the browser checks the text against. A document's pattern is screened first (\`unsafe-pattern\`): at most ${limits.maxPatternLength} characters, valid in unicode mode, no backreferences, lookbehind or named groups, and a bounded number of ways to match: no repeated group whose passes can share characters (\`(a+)+\`, \`(a|ab)*\`; \`[a-z0-9]+(-[a-z0-9]+)*\` is fine) and at most two open-ended repetitions that can trade characters with what follows them (\`[^@\\s]+@[^@\\s]+\\.[^@\\s]+\`, not \`.+@.+\\..+\`). Browsers compile the pattern with the \`v\` flag and ignore one that is not valid that way: inside a character class write a hyphen as \`\\-\` (\`[\\w.\\-]+\`, not \`[\\w.-]+\`) and escape \`( ) [ ] { } / |\`, or the input checks nothing. A class that holds \`&&\` or \`--\` is rejected. With a \`pattern\`, a \`value\` or \`defaultValue\` in the document is at most ${limits.maxPatternSubjectLength.toLocaleString('en-US')} characters (\`limit-exceeded\`).`,
      `\`minlength\` and \`maxlength\` are whole numbers from 0 to ${thousands(limits.maxTextLengthBound)}; \`min\` and \`max\` are numbers from -1e15 to 1e15; \`step\` is greater than 0 and at most 1e15. ${outOfRange}`,
      'Enter in an input of a document never submits a form of the page: the renderer sets `noSubmitOnEnter`, which a document cannot change (`unknown-property`). Map `ae-input-change` to an action instead.',
    ],
  },
  {
    tagName: 'ae-pagination',
    limits,
    properties: {
      currentPage: count(1, limits.maxPages),
      totalPages: count(0, limits.maxPages),
      siblingCount: count(0, limits.maxSiblingCount),
    },
    notes: [
      `\`siblingCount\` is a whole number from 0 to ${limits.maxSiblingCount}, and the element draws at most ${2 * limits.maxSiblingCount + 5} page buttons and gaps in all. In the middle of the range that is \`siblingCount\` pages on each side of the current page; near the first or last page the pages that have no room on one side are drawn on the other, so the row keeps its length: page 1 of 80 with 10 siblings shows pages 1 to 23, a gap and page 80. \`totalPages\` is a whole number from 0 to ${thousands(limits.maxPages)} and \`currentPage\` from 1 to the same; a \`currentPage\` beyond \`totalPages\` is shown as the last page. ${outOfRange}`,
    ],
  },
  {
    tagName: 'ae-popover',
    limits,
    properties: { offset: amount(-limits.maxOffset, limits.maxOffset) },
    notes: [
      `\`offset\` is a number of pixels from -${thousands(limits.maxOffset)} to ${thousands(limits.maxOffset)}. ${outOfRange}`,
    ],
  },
  {
    tagName: 'ae-progress',
    limits,
    properties: {
      value: amount(0, limits.maxNumber),
      max: { type: 'number', exclusiveMinimum: 0, maximum: limits.maxNumber },
    },
    notes: [
      `\`value\` is a number from 0 to 1e15 and \`max\` a number greater than 0 and at most 1e15; a \`value\` above \`max\` shows a full bar. ${outOfRange}`,
    ],
  },
  {
    tagName: 'ae-textarea',
    limits,
    properties: {
      rows: count(1, limits.maxTextareaRows),
      minlength: length,
      maxlength: length,
    },
    notes: [
      `\`rows\` is a whole number from 1 to ${thousands(limits.maxTextareaRows)}; \`minlength\` and \`maxlength\` are whole numbers from 0 to ${thousands(limits.maxTextLengthBound)}. ${outOfRange}`,
    ],
  },
  {
    tagName: 'ae-file-picker',
    limits,
    properties: {
      maxSize: count(1, limits.maxNumber),
      maxFiles: count(1, limits.maxFileCount),
    },
    notes: [
      `\`maxSize\` is a whole number of bytes from 1 to 1e15 and \`maxFiles\` a whole number from 1 to ${thousands(limits.maxFileCount)}; leave either out for no limit. ${outOfRange}`,
      'The person chooses the files; a document cannot set them. The detail of an `ae-file-picker-change` action holds the chosen `File` objects (`files`) and that of an `ae-file-picker-reject` action the files that were not added, each with its reason; the renderer passes both on as they are, so the page that handles the action receives the files themselves.',
    ],
    example: {
      version: '1',
      root: {
        component: 'ae-file-picker',
        id: 'receipts',
        props: {
          label: 'Receipts',
          helpText: 'PDF or image, up to 5 MB each',
          accept: '.pdf,image/*',
          multiple: true,
          maxSize: 5_000_000,
          maxFiles: 10,
        },
        actions: {
          'ae-file-picker-change': 'receipts-chosen',
          'ae-file-picker-reject': 'receipts-rejected',
        },
      },
    },
  },
  {
    tagName: 'ae-sidenav',
    limits,
    properties: {
      items: {
        type: 'array',
        maxItems: limits.maxSidenavItems,
        items: sidenavItemAt(1),
        'x-maxObjects': limits.maxSidenavItems,
      },
      expandedIds: { type: 'array', maxItems: limits.maxSidenavItems, items: id },
    },
    hostOnly: {
      icons:
        'Named icons belong to the page; write path data or an emoji in the `icon` of an item.',
      breakpoint:
        'The width at which the menu moves over the page belongs to the layout of the page.',
      side: 'The edge of the page the menu is at belongs to the layout of the page.',
      match:
        'Finding the open item from the address of the page is a feature the page loads; a document names it with `current`.',
      storageKey: "What a page keeps in the browser of its user is the page's decision.",
      submenu: panelReason,
      flyoutThreshold: panelReason,
      hoverOpenDelay: panelReason,
      hoverCloseDelay: panelReason,
      noHover: panelReason,
      expandOnHover:
        'Showing the names while the pointer is in the menu is a feature the page loads.',
    },
    notes: [
      `\`items\` is a list of at most ${limits.maxSidenavItems} objects \`{ id, label, icon?, badge?, disabled?, group?, placement?, children?, defaultExpanded? }\`, counted on all levels together. \`icon\` is text: SVG path data for a 24 by 24 box (\`M4 11l8-7 8 7\`), an emoji or one or two characters. \`placement\` is \`start\` or \`end\` (the bottom of the menu). Neighbors with the same \`group\` stand under it as a heading.`,
      `\`children\` is a list of at most ${limits.maxSidenavChildren} items of the same shape, without \`group\` and \`placement\`; a menu has at most ${limits.maxSidenavDepth} levels. They open in place below their item. \`defaultExpanded\` shows them from the start, \`expandedIds\` lists the ids of the items that are open, and the items above \`current\` open by themselves. An item with children opens and closes when it is used and is not reported by \`ae-sidenav-select\`.`,
      linkReason,
      'Use a side menu for the main places of an application, where there are more than a handful or they nest. For a few views of one page use `ae-tabs`; to show where the open page is in a hierarchy use `ae-breadcrumb`.',
    ],
    example: {
      version: '1',
      root: {
        component: 'ae-sidenav',
        id: 'main-menu',
        props: {
          label: 'Main',
          current: 'home',
          items: [
            { id: 'home', label: 'Home', icon: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z', group: 'Work' },
            {
              id: 'inbox',
              label: 'Inbox',
              icon: '✉',
              badge: 3,
              group: 'Work',
              children: [
                { id: 'unread', label: 'Unread', badge: 3 },
                { id: 'archive', label: 'Archive' },
              ],
            },
            { id: 'reports', label: 'Reports', icon: '▤', group: 'Insight' },
            { id: 'help', label: 'Help', icon: '?', placement: 'end' },
          ],
        },
        actions: { 'ae-sidenav-select': 'open-page' },
      },
    },
  },
  {
    tagName: 'ae-toast',
    limits,
    properties: { duration: delay },
    notes: [
      `\`duration\` is a number of milliseconds from 0 (the toast stays until it is closed) to ${thousands(limits.maxDelay)}, the longest time a browser timer keeps. ${outOfRange}`,
    ],
  },
  {
    tagName: 'ae-tooltip',
    limits,
    properties: { hoverDelay: delay, hideDelay: delay },
    notes: [
      `\`hoverDelay\` and \`hideDelay\` are numbers of milliseconds from 0 to ${thousands(limits.maxDelay)}, the longest time a browser timer keeps. ${outOfRange}`,
    ],
  },
];
