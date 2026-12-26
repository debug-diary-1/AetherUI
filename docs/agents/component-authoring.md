# Component authoring for agents

## Interface

Each AetherUI custom element is a deep module. Its interface includes more than exported TypeScript names:

- tag and registration function;
- properties, reflected attributes, defaults, and valid values;
- emitted events and event detail;
- slots, CSS parts, and CSS properties;
- focus, keyboard, form, and accessibility behavior;
- ordering constraints and error modes.

Describe those facts in source JSDoc using Custom Elements Manifest annotations. The generated manifest is the source for package metadata, LLM documentation, runtime validation, and framework types.

## Structured properties in agent documents

A property that takes structured JSON (a list of columns, a view object) is only as safe as its validation. The catalog's type text checks the kind of value, not its contents. When a model may set such a property, the package declares an agent contract module (`packages/grid/agent-contract.mjs` is the full example; `packages/core/agent-contract.mjs` holds the option lists, the tree data and the input pattern of the core elements) with:

- a schema for each structured property, in the JSON Schema subset listed in `packages/agent/README.md`, with a size limit on every string, list and object;
- limits at or below what the element itself accepts, so a validated document renders as written;
- notes for models, and an example document that the evals validate;
- for a value that is a regular expression, `x-safePattern` (`true`, `"grid"` when `<ae-grid>` compiles it, `"input"` when a browser compiles it as the pattern of an input, where a class with `&&` or `--` means something else); for an id other values refer to, `x-defines` on the id and `x-ref` on each reference; for a field name, `x-keyPath`;
- for a nested or recursive value, the schema written out once per level the element reads, with `x-maxObjects` and `x-maxListItems` for limits on the whole (the grid's column groups); for ids the element generates itself, `x-generatedPrefixes` on the references that may name them;
- `nonActionEvents` for events that fire many times per gesture or that only code in the page can answer, and `defaults` for values the renderer should set when a document is silent (a safe default the element itself does not have);
- for a value that is one of several shapes, `oneOf` with a discriminator: by a constant, by the presence of a key, or by JSON type (the grid's menu items and advanced filter entries); for a formula in the grid's language, `x-formula`;
- `columnRules` for what holds between a list of columns and the rows, which no schema of one property can say: formulas that name existing columns without a circle and within a budget of work over all rows and for one row (by the component's own estimate of what a formula costs: the grid's `formula-cost.ts` exists word for word in `packages/agent/src`, a test compares the copies, and another gives generated documents to the validator and the grid so that the validator never accepts what the grid refuses to compute), and columns that may read only safe addresses from the rows (links that resolve to http, https or mailto; images that are `data:image` URLs the document carries, so the page never fetches an address a model wrote). Measure before you allow anything a model can make expensive;
- under `columnRules` as well, what a document can make the element do in all: `charts` bounds the values a chart draws, and `spans` the work of merged cells. Before a contract takes a new feature, give the element the largest input the schemas would accept and look at what it does. Each cap of the grid's charts and merged cells held on its own; the product of two of them did not (columns that merge rows, times the rows of a merged cell, times the `colSpan` rules of a row), until the grid bounded that product itself. A rule between properties is the place for such a bound, and `scripts/agent-validator-only-rules.mjs` the place where it is published. When the element gains a bound of its own, restate the rule against it and measure again: a cap that only the document has is kept while a measurement supports it, and removed when it does not (the grid's charts once made 95,000 elements for what is now 8,300);
- for what the element would accept and then ignore, or draw as something else, with a console warning at most: refuse it, because nothing reads the console of a generated page. Keys of one object that do not go together are `x-notTogether: [{ keys, reason }]` on its schema (the grid's `rowSpan` with `colSpan`; a time axis on a chart type that has none), and what needs another property to be set is `requires` on the contract (the page of a view needs `pagination`; a chart of the pivot needs a pivot with rows and values). Both are published in standard JSON Schema as well, so a schema validator alone refuses them. What depends on the columns (a time axis needs a date column) is a rule under `columnRules`;
- `textLimits` for text that must be shorter when another property is set (`{ property, when, maxLength }`: the `value` of a text input next to a `pattern`, which the browser matches against it);
- `hostOnly` for properties a document must not set at all, each with the reason: a property that needs code in the page (the grid's `remote`), that belongs to the application (its `messages`), or that switches on code the page registered (its `allowCustom...` properties). A key of a public type that stays out goes under `notExposed`, with its reason;
- reasons a document is given. A key or a value that a model is likely to write because the element has it (a key of the element's own type that the contract leaves out, a name an earlier version had) should be refused with what to do instead, not as a typing mistake: `x-refusedKeys: { key: reason }` on the closed object, `x-refusedValues: { value: reason }` next to an `enum` or a `oneOf`, and `notProperties: { name: reason }` on the contract for a name that is not a property of the element at all. The grid's `notExposed` entries are published this way. A reference to something the page registered (a component by name) belongs here: the renderer creates the element, so the page cannot have allowed it, and the contract cannot know the registered names;

Decide per key, and write the reason next to the decision. Ask whether the element can show the value without code in the page, whether the validator can bound it, and whether a safe default the renderer forces on still holds for it: the grid's nested detail grid is left out because the grid builds it without the copy guard the contract forces on. When a limit is the element's own, make the contract's number equal to it and compare the two in `scripts/agent-artifacts.test.mjs`, so a document is refused exactly where the element would start to clamp or drop.

The renderer assigns properties in catalog order; list under `assignLast` the ones that read other properties when they are set. The contract can also name `conflicts`, pairs of properties a document must not set together because the outcome would depend on assignment order (or for another `reason`, which the issue then gives), and mark an id schema with `x-reservedPrefixes` for ids the component keeps for itself. Every string on a node (id, slot, action identifier, text) and every object already has a limit in the validator; a new property with only type text inherits them. Type text checks the kind of a value and, for `string[]`, `number[]` and `boolean[]`, the kind of each item. A list of objects needs a schema: without one nothing says what an entry holds, and an element that reads `entry.label` meets whatever a model wrote there.

Two tests hold every component to this. `packages/agent/test/catalog-sweep.test.ts` renders, for every property of every element, each of a set of awkward values that the validator accepts, and fails on any error that reaches the page. `scripts/agent-schema-parity.test.mjs` generates documents from the published schema and fails when the schema file and the validator disagree for a reason that is not listed in `scripts/agent-validator-only-rules.mjs`. A rule the schema cannot express goes on that list, which the generator publishes; a rule it can express is written in the schema as well.

Register the module in `sources` in `scripts/generate-agent-artifacts.mjs`. The generator refuses unbounded or unsupported schemas, and a property without an attribute joins the agent contract only when it has a schema. Functions and renderers are never part of a contract.

## Implementation

Keep rendering and lifecycle orchestration in the element. Move substantial pure state transitions or algorithms into an internal controller only when that produces locality. Controllers are implementation details rather than a second public interface.

Use one canonical implementation for a behavior. Re-export it from additional packages instead of maintaining divergent copies.

## Verification

Tests cross the same seam as consumers. Assert on DOM state, roles, accessible names, focus, keyboard behavior, emitted events, and public properties. Tests should survive controller or rendering refactors.

Every new or changed element needs:

1. a registration test;
2. property/attribute tests;
3. event-detail tests;
4. keyboard and focus tests where interactive;
5. an accessibility assertion;
6. an executable usage example represented in the generated catalog.

Run `pnpm check` when the module's interface and implementation agree and all generated artifacts are current.
