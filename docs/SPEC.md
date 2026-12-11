# SPEC — `dsh-session-beautify`

Technical contract of the plugin: what it relies on in the host, what it owns itself, and where the boundaries are.

---

## 1. Host facts this plugin depends on

Every fact here was read out of the installed DSH client bundle
(`DeepSeek Harness.app/Contents/Resources/app.asar` →
`@deepseek-ai/dsh-client-ui-workspace/lib/client.js`) or observed on a live host.

### 1.1 The session row handle

The host renders every session row with a stable, id-bearing attribute:

```js
// dsh-client-ui-workspace/lib/client.js:2274-2277
jsx("div", {
  ref: rowRef,
  "data-row-key": `session:${node.id}`,
  className: clsx(Rows_module_css_default.sessionRow, ...),
  role: "treeitem",
  ...
})
```

`data-row-key` is the **only** id-bearing attribute on the row. The class names are
CSS-module hashes (`JoiKIa_sessionRow`, `JoiKIa_title`, …) and change with the
host's build, so they are never used.

The workspace (project) row carries the same attribute with its own prefix:

```js
// dsh-client-ui-workspace/src/client/rows/Rows.tsx:295-302 (ProjectRow)
jsx("div", {
  className: clsx(Rows_module_css_default.projectRow, ...),
  "data-row-key": `workspace:${group.key}`,
  role: "treeitem",
  ...
})
```

`group.key` is the workspace id (`buildGroup(workspace.workspaceId, …)`, `tree.ts:347-350`),
not the path — so renaming a workspace keeps its style. The ungrouped bucket's
key is the empty string (`UNGROUPED_KEY = ''`, `tree.ts:18`), which makes its
handle the bare `workspace:`. **That row has no workspace id and is never painted.**

### 1.2 The row's child sequence

The row's children are always emitted in this order (`client.js:2304-2353`):

| index | element | note |
|---|---|---|
| 0 | `span.slot` | the leading cell: the official status dot, or the `sidebar.session.row.leading` slot |
| 1 | `span.title` | the session title |
| 2 | `span.time` | the relative timestamp (not on blank rows) |
| 3 | `span.pinIndicator` | only on pinned rows |
| last | `span.rowActions` | the hover action strip (not on blank rows) |

**The title is therefore always `children[1]`.** The plugin checks that the child
is a `SPAN` before writing to it, so a host version that reshuffles the row makes
the plugin paint nothing rather than colour the wrong cell.

### 1.2b The workspace row's child sequence

`ProjectRow` emits a different sequence (`Rows.tsx:314-344`):

| index | element | note |
|---|---|---|
| 0 | `span.slot.folder` | the folder glyph, or the open-folder variant while expanded |
| 1 | `span.slot.chevron` | the expand triangle |
| 2 | `span.projectText` | **wraps** the label |
| 3 | `span.rowActions` | the menu trigger and the New Session button |

The label is `children[2].children[0]`. A session row's `children[1]` is a `SPAN`
too, so a painter that only checked "second child is a span" would silently
colour the workspace **chevron** — `workspaceTitleElementOf` descends one level
further and refuses a non-`SPAN` label.

### 1.3 The host already renders a timestamp

The host renders the session's `updatedAt` as a compact relative time in the
`span.time` cell (`client.js:2318-2322`), styled `font-size:10px` with the
tertiary label colour, and hidden while the row is hovered (the hover action
strip takes its place).

**Consequence for this plugin:** the host owns the timestamp cell, and the plugin
does not touch it. The plugin only styles `children[1]`, so the timestamp keeps
the host's own colour and the plugin never competes with it.

### 1.4 The seats this plugin occupies

| Seat | Kind | Registration |
|---|---|---|
| `sidebar.workspaces.session.menu.item` | list | `id: "session-beautify.appearance"`, `order: 450`, `locale: NS` |
| `shell.overlay` | list | `id: "session-beautify.overlays"`, `locale: NS`, `store: uiSeat` |
| `contextMenus` (target `workspace`) | client service | `id: "session-beautify.workspaceAppearance"`, `order: 250` |
| `contextMenu.icon` | keyed | `key: "session-beautify.appearance"` |
| `sidebar.session.row.trailing` | list | `id: "session-beautify.badge"`, `order: 100`, `locale: NS`, `store: configSeat` |
| `sidebar.session.row.leading` | list | `id: "session-beautify.dot"`, `order: 100`, `locale: NS`, `store: configSeat` |
| `sidebar.session.row.hover` | list | `id: "session-beautify.summary"`, `order: 100`, `locale: NS`, `store: configSeat` |
| `sidebar.workspaces.session.row.action` | list | `id: "session-beautify.quick"`, `order: 300`, `locale: NS`, `store: configSeat` |
| `settings.section` | list | `id: "session-beautify"`, `order: 78`, `label: () => …`, `locale: NS`, `store: configSeat` |
| `settings.section.icon` | list | `id: "session-beautify"` |

The list entries carry a non-empty `id`; the keyed icon entry carries a `key`
instead. The menu seat's
props are `{ sessionId, displayTitle }` plus the inherited `useMenuOpenState` and
`t` — **there is no `updatedAt` in them**, which is why the plugin never needs
it.

**A keyed seat carries no id.** `contextMenu.icon` is keyed, not listed: the
registration is `{ name: "contextMenu.icon", key: … }` and nothing else. Giving it
an `id` as well is a different shape and is not what the shipped plugins use.

**The row seats are the host's, not ours.** The host renders the session row as
status cell / title / time / pin / action strip, and offers
`sidebar.session.row.leading` (the leading cell), `sidebar.session.row.trailing`
(the strip next to the timestamp), `sidebar.session.row.hover` (the hover card) and
`sidebar.workspaces.session.row.action` (the row's own action button). The plugin
paints into those seats instead of re-implementing the row.

**The settings page is a first-class section.** `settings.section` renders a nav
row from the section's `label`, and the section component receives `close` and the
host's `useStore`/`t`. `settings.section.icon` supplies its glyph.

### 1.5 How the client bundle is served

The host lists the plugin in the boot manifest and serves the browser half from:

```
/plugins/??<comma-separated package list>/client.js&rev=<content hash>
```

A request for the current bundle looks like this (the bracketed values are
placeholders the host fills in at request time):

```
/plugins/??dsh-session-beautify/client.js&rev=<content hash>   →  200, <bundle size> bytes
```

The `??` prefix and the trailing `&rev=` are literal parts of that URL form, not
a query string in the usual sense. The `rev` is a content hash the host computes
from the current `lib/client.js`, and the byte count is the size of that same
bundle at the time of the request; both change with every client edit. Treat them
as observations of a single build, not permanent values — do not hard-code a
particular `rev` or byte count in documentation, checks, or scripts.

### 1.5b The workspace extension point

Workspace rows expose **no Slot seat at all** — the host renders them end to end.
The supported extension point is the shared context-menu capability:

```ts
ctx.contextMenus.register({
  id, target: 'workspace', order,
  resolve: ({ workspaceId, path, displayTitle }) => MenuAction[] | Promise<MenuAction[]>,
})
```

`ctx.contextMenus` is provided by `dsh-client-ui-context-menu`
(`src/client/index.ts:134`) and the target family is declared by
`dsh-client-ui-workspace`'s `ContextMenuTargetMap` augmentation
(`src/client/contract/slots.ts`). Built-in neighbours on that family:
`workspace.rename` (100), `open-in-app.workspace` (200), `workspace.delete` (300),
so this plugin sits at **250** — above the destructive row.

`contextMenus` is a service name like any other, and it is acquired through a
**nested** `scope.inject(['contextMenus'], …)` inside the outer
`ctx.inject(['slots','locale'], …)`. A single flat declaration would park the
plugin's whole fiber on a host without that service and take session styling down
with it; the nested form degrades to "workspace menu missing".

### 1.6 The platform module table

The client bundle may only `require` from this frozen table (enforced by the
host's client module system):

```
react, react/jsx-runtime, react-dom, react-dom/client, @deepseek-ai/cordis,
@deepseek-ai/dsh-client-store, @deepseek-ai/dsh-client-ui-slots,
@deepseek-ai/dsh-client-ui-primitives, @deepseek-ai/dsh-client-ui-dockkit
```

This plugin requires exactly three: `react`, `@deepseek-ai/dsh-client-store`,
`@deepseek-ai/dsh-client-ui-primitives`. `tests/bundle.test.js` asserts it.

---

## 2. What this plugin owns

### 2.1 The style model

A stored entry per session id **and** per workspace id:

```ts
{
  color?: string,        // #rrggbb
  auto?: boolean,        // adapt the colour to the light/dark scheme
  glow?: number,         // 0..14 px, borrows the text colour
  weight?: number,       // 400 | 500 | 600 | 700
  spacing?: number,      // 0 | 0.5 | 1 | 2 px
  opacity?: number,      // 1 | 0.85 | 0.7 | 0.5
  background?: string,   // tinted pill behind the label
  badge?: string,        // up to 4 code points, shown after the timestamp
  shadow?: boolean,
  italic?: boolean,
  underline?: boolean,
  strike?: boolean,
  mono?: boolean,
  icon?: boolean         // tint the workspace folder glyph
}
```

The same entry shape is stored per session id **and** per workspace id, in two
tables of one store (`styling`, `workspaceStyling`). Both are read with a `|| {}`
fallback, so a snapshot persisted before the workspaces feature existed still
loads.

Rules, all asserted in `tests/core.test.js`:

- **The fields are independent.** A user who only picks a weight gets the weight;
  the colour is not a gate. (The upstream plugin this was modelled on had the
  colour as a gate — that bug was not copied.)
- **A glow needs a colour.** A glow has no colour of its own, it borrows the text
  colour, so `normalizeStyle` drops a glow that has no colour to borrow. Keeping
  it would store a style that can never be applied and would come back as a
  phantom setting the next time the dialog opens.
- **An entry that carries nothing is not an entry.** `normalizeStyle` returns
  `null` for an all-default object, so 「清除自定义」 really removes the row from
  the table instead of storing a row of zeroes.

### 2.2 Two stores, on purpose

| Store | Persisted | Holds |
|---|---|---|
| `config` | `dsh.sessionBeautify.styling.v1` | the whole document: both style tables, the rules, the presets, the theme pack, the options |
| `ui` | — | the open dialog and its draft |

The host's store writes the **whole** state to `localStorage` on every change
once a `persist` key is present. Persisting the dialog state would resurrect a
half-open dialog after a reload, so the dialog lives in a store without a
`persist` key.

**The persisted key did not change.** v0.3.0's document is a superset of
v0.2.x's: the two style tables keep their names and their entries keep their
meaning, and the new collections are simply empty. `normalizeDocument` reads the
older shape and fills them in, so an existing installation keeps its colours
without a migration step.

**One document, one export.** The user presets, the rules and the theme pack live
in the same store as the colours, because the export is one JSON document and an
import is expected to land the whole feature at once.

### 2.2b Rules, presets and the theme pack

**Rules** are pure data. Each rule matches on up to five facets — title
substring or regular expression, working-directory path, workspace path, session
state (`running` / `idle` / `done` / `subagent`) — and every facet it leaves unset
matches everything. A rule that sets no facet at all is not stored: it would
colour every row on sight, which is never what the user meant.

The winning rule is the one with the lowest `order`, ties broken by id, so the
order is total and does not depend on the order the rules were created in. An
explicit per-row style always beats a rule.

**The facts a rule matches against come from the host's own services** —
`sessions` (the session controller's list snapshot), `workspaces` (the workspace
controller's list snapshot) and `uiSession` (the status snapshot that distinguishes
`done`). Each is acquired through its own nested inject, so a host that ships
none of them still runs the plugin; it just has no facts to match against.

**Presets** are named style bundles. Fourteen ship with the plugin; a user's own
presets are stored in the document and listed after the built-ins.

**The theme pack** is a token layer over the host's own palette, not a theme of
its own:

```js
theme.overrideTokens("dsh-session-beautify", {
  "--dsw-alias-bg-base": { light: "#f4f6fb", dark: "#0f1218" },
  …
})
```

The host's `theme` service stacks one layer per `source`, later layers win, and
each token needs **both** a `light` and a `dark` value — a bare string throws.
Removing the pack restores the host's palette exactly, because the plugin disposes
its own layer rather than writing styles of its own.

The host's theme-change event is emitted on the root context, which a sibling
plugin never hears, so the plugin watches `body[data-ds-dark-theme]` with a
`MutationObserver` to learn that the scheme flipped.

### 2.3 Painting

`writeTitleStyle(title, entry)` writes the managed properties as inline styles
on the label element, after clearing whatever it wrote there before (so
「清除自定义」 really clears). Every property it writes is listed in
`MANAGED_STYLE_PROPERTIES`, so removing the plugin's styling removes exactly what
it added and nothing the host wrote.

Two thin wrappers pick the right label: `paintRow` for a session row,
`paintWorkspaceRow` for a workspace row. Dispatch goes through `rowKindOfKey` /
`targetOfRowKey`, which read the kind from the `data-row-key` prefix and the entry
from the matching table.

A `MutationObserver` on `document.body` repaints rows when the host re-renders
the sidebar. It is deliberately narrow:

- it returns immediately unless at least one row (session **or** workspace)
  carries a custom style;
- it only reacts to added nodes that belong to a host row.

One query (`ROW_SELECTOR_ALL`, the union of the two prefixes) serves the full
repaint, the observer and the unload cleanup, so none of them walks the document
twice.

When the plugin is torn down the observer is stopped and every row's inline style
is removed — each kind through its own label lookup, so a workspace unload clears
the name and not the chevron.

---

## 3. Deliberate non-goals

| Not done | Reason |
|---|---|
| Replacing the sidebar | the plugin never takes the `sidebar.workspaces` seat; it only decorates what the host draws |
| A tinted workspace row | only the name is styled; the row's hover and selection backgrounds stay the host's |
| An icon for a session row | the leading cell is the official status dot |
| Font outline | a text stroke bleeds into the timestamp cell and needs an extra reset rule |
| A global default appearance | a session either has its own style, a rule's style, or none |
| Cross-device sync | would require a host-side settings service (a schemastery `Config`), which this plugin deliberately does not have |
| Editing the host's rows | the plugin writes inline styles and paints into the host's own seats; it never re-renders the tree |

---

## 4. Failure modes and what happens

| Situation | Behaviour |
|---|---|
| The `slots` service never arrives | the plugin registers nothing and does not throw; the host's sidebar is untouched |
| The `locale` service never arrives | the plugin registers nothing, same as when `slots` is missing; its built-in translator is never used as a fallback |
| The `contextMenus` service never arrives | the nested inject never fires: no workspace menu, session styling unaffected |
| The `contextMenu.icon` keyed seat is refused | the menu entry is registered first and still works without a glyph |
| The `sessions` / `workspaces` / `uiSession` services never arrive | the fact layer stays empty: rules match nothing, everything else works |
| The `theme` service never arrives | no token layer is applied; the host's palette is untouched |
| The host's palette is overridden by another plugin | layers stack by source, so both apply; the host's own layer still wins over nothing |
| The host renames `data-row-key` | the plugin paints nothing and logs one warning to the console naming the attribute it looked for |
| The host reshuffles the row's children | `titleElementOf` refuses a child that is not a `SPAN`; nothing is painted |
| The browser has no `localStorage` | the host's store already degrades; the styles simply do not survive a reload |
| The plugin is unloaded | the observer stops and the inline styles are removed |

---

## 5. Test layers

| File | Technique | Covers |
|---|---|---|
| `tests/core.test.js` | pure functions, plus a fake DOM | the style model, normalisation, colour maths, rules and rule matching, presets, the document and its backward-compatible read, the theme pack's contract, both label lookups, both painters, key dispatch, a full two-shape repaint, the fact layer, undo/redo, dictionary key parity |
| `tests/bundle.test.js` | the real bundle in a `node:vm` sandbox with a stub loader | the module id, the platform-module whitelist, the seat registrations and their kinds, the workspace menu contribution (target / order / actions), inertness without services, degradation without `contextMenus`, the stores' persistence |
| `tests/helpers.js` | — | the loader harness, the React / primitives / store stubs, the fake DOM, both row shapes, the scope with and without `contextMenus` |

**The bundle runs in a `node:vm` context**, so every array and object it returns
belongs to that realm. `assert.deepEqual` compares prototypes, so the tests wrap
such values in `Array.from(…)` before comparing them.

There is no React render test: the dialog is a thin wrapper over the pure model,
and `tests/core.test.js` covers the model directly.
