/**
 * Core logic tests.
 *
 * The appearance model is pure: a stored entry becomes an inline style object,
 * a rule matches a set of facts, and the document is normalised before it is
 * stored. These rules are what the painter on the host's DOM depends on, so
 * they are asserted directly rather than through a render.
 */

import assert from "node:assert/strict";
import test from "node:test";

import { loadClient, stubDocument, stubRow, stubWorkspaceRow } from "./helpers.js";

/** Load the bundle once; the pure surface never changes between tests. */
const { plugin } = await loadClient();
const {
  toRowStyle,
  normalizeStyle,
  normalizeRule,
  normalizePreset,
  normalizeDocument,
  normalizeThemePack,
  emptyDocument,
  colorToRgb,
  rgbToHex,
  contrastRatio,
  adaptColor,
  resolveColor,
  ruleMatches,
  matchRule,
  effectiveStyle,
  isValidRegex,
  sameStyle,
  escapeForSelector,
  titleElementOf,
  paintRow,
  workspaceTitleElementOf,
  paintWorkspaceRow,
  targetOfRowKey,
  stateOfSummary,
  factsOfSession
} = plugin.__test;

test("toRowStyle returns null when there is nothing to apply", () => {
  assert.equal(toRowStyle(null), null);
  assert.equal(toRowStyle(undefined), null);
  assert.equal(toRowStyle({}), null);
  assert.equal(toRowStyle({ color: "", glow: 0, weight: 0, shadow: false }), null);
});

test("toRowStyle keeps the fields independent of each other", () => {
  // A user who only picks a weight and never touches the colour still gets the
  // weight: colour is not a gate.
  const weightOnly = toRowStyle({ weight: 600 });
  assert.equal(weightOnly.fontWeight, 600);
  assert.equal(weightOnly.color, undefined);
  assert.equal(weightOnly.textShadow, undefined);

  const colorOnly = toRowStyle({ color: "#5b8def" });
  assert.equal(colorOnly.color, "#5b8def");
  assert.equal(colorOnly.fontWeight, undefined);

  const shadowOnly = toRowStyle({ shadow: true });
  assert.equal(shadowOnly.textShadow, "1px 1px 2px rgba(0,0,0,.85)");
  assert.equal(shadowOnly.color, undefined);
});

test("toRowStyle emits a glow only when there is a colour to borrow", () => {
  // A glow has no colour of its own, so without a text colour there is nothing
  // to emit and the whole style stays empty.
  assert.equal(toRowStyle({ glow: 6 }), null);
  assert.equal(toRowStyle({ glow: 6, color: "#5b8def" }).textShadow, "0 0 6px #5b8def");
});

test("toRowStyle combines a glow and a shadow in one text-shadow", () => {
  const style = toRowStyle({ glow: 4, color: "#5b8def", shadow: true });
  assert.equal(style.textShadow, "0 0 4px #5b8def,1px 1px 2px rgba(0,0,0,.85)");
});

test("toRowStyle rejects a colour that is not a six-digit hex", () => {
  assert.equal(toRowStyle({ color: "red" }), null);
  assert.equal(toRowStyle({ color: "#5b8" }), null);
  assert.equal(toRowStyle({ color: "#5b8def" }).color, "#5b8def");
});

test("toRowStyle clamps the glow to the offered range", () => {
  assert.equal(toRowStyle({ glow: 99, color: "#5b8def" }).textShadow, "0 0 14px #5b8def");
});

test("toRowStyle renders the new text decorations", () => {
  assert.equal(toRowStyle({ italic: true }).fontStyle, "italic");
  assert.equal(toRowStyle({ underline: true, strike: true }).textDecoration, "underline line-through");
  assert.equal(toRowStyle({ spacing: 1 }).letterSpacing, "1px");
  assert.equal(toRowStyle({ opacity: 0.5 }).opacity, "0.5");
  assert.ok(toRowStyle({ background: "#5b8def" }).backgroundColor.startsWith("rgba("));
});

test("normalizeStyle drops an entry that carries nothing worth keeping", () => {
  assert.equal(normalizeStyle(null), null);
  assert.equal(normalizeStyle({}), null);
  assert.equal(normalizeStyle({ color: "", glow: 0, weight: 0, shadow: false }), null);
});

test("normalizeStyle clamps the glow into 0..14", () => {
  assert.equal(normalizeStyle({ glow: 99, color: "#5b8def" }).glow, 14);
  assert.equal(normalizeStyle({ glow: 3.7, color: "#5b8def" }).glow, 3);
  // A glow borrows the text colour: without one there is nothing to keep.
  assert.equal(normalizeStyle({ glow: -4 }), null);
  assert.equal(normalizeStyle({ glow: 99 }), null);
});

test("normalizeStyle keeps only the offered font weights", () => {
  assert.equal(normalizeStyle({ weight: 600 }).weight, 600);
  assert.equal(normalizeStyle({ weight: 550 }), null);
});

test("normalizeStyle lowercases the colour and drops an invalid one", () => {
  assert.equal(normalizeStyle({ color: "#5B8DEF" }).color, "#5b8def");
  assert.equal(normalizeStyle({ color: "not-a-colour" }), null);
});

test("normalizeStyle turns the shadow flag into a strict boolean", () => {
  assert.equal(normalizeStyle({ shadow: true }).shadow, true);
  assert.equal(normalizeStyle({ shadow: "yes" }), null);
});

test("normalizeStyle keeps the badge short", () => {
  assert.equal(normalizeStyle({ badge: "🔥🔥🔥🔥🔥" }).badge, "🔥🔥🔥🔥");
  // A badge that is only whitespace carries nothing, so the whole entry goes.
  assert.equal(normalizeStyle({ badge: "  " }), null);
});

test("the colour helpers round-trip", () => {
  const channels = colorToRgb("#5b8def");
  assert.equal(channels[0], 91);
  assert.equal(channels[1], 141);
  assert.equal(channels[2], 239);
  assert.equal(rgbToHex(91, 141, 239), "#5b8def");

  const bare = colorToRgb("5b8def");
  assert.equal(bare[0], 91);
  assert.equal(colorToRgb("nope"), null);
});

test("rgbToHex clamps out-of-range channels", () => {
  assert.equal(rgbToHex(-10, 300, 12.6), "#00ff0d");
});

test("the contrast helpers behave like the WCAG definition", () => {
  const black = colorToRgb("#000000");
  const white = colorToRgb("#ffffff");
  assert.equal(Math.round(contrastRatio(black, white)), 21);
  assert.equal(Math.round(contrastRatio(black, black)), 1);

  // An unreadable colour is pushed away from the background until it is not.
  const adapted = adaptColor(colorToRgb("#777777"), white, 3, "light");
  assert.ok(contrastRatio(adapted, white) >= 3);
});

test("resolveColor only adapts when auto is on", () => {
  assert.equal(resolveColor("#5b8def", false, "light"), "#5b8def");
  // A colour that already reads well on the light background is left alone.
  assert.equal(resolveColor("#5b8def", true, "light"), "#5b8def");
  // A washed-out one is pushed away from the background until it reads.
  const adapted = resolveColor("#9a9a9a", true, "light");
  assert.notEqual(adapted, "#9a9a9a");
  assert.ok(contrastRatio(colorToRgb(adapted), colorToRgb("#ffffff")) >= 3);
  assert.equal(resolveColor("nope", false, "light"), "");
});

test("escapeForSelector neutralises a quote", () => {
  assert.equal(escapeForSelector('a"b'), 'a\\"b');
  assert.equal(escapeForSelector("a\\b"), "a\\\\b");
});

test("titleElementOf picks the second child and refuses anything else", () => {
  const row = stubRow("s1");
  assert.equal(titleElementOf(row), row.children[1]);
  assert.equal(titleElementOf(stubRow("s1", 1)), null);
  assert.equal(titleElementOf(null), null);

  const broken = stubRow("s1");
  broken.children[1] = { tagName: "DIV", style: {} };
  assert.equal(titleElementOf(broken), null);
});

test("paintRow writes the style onto the title only", async () => {
  const row = stubRow("s1");
  const painted = paintRow(row, { color: "#5b8def", glow: 4, weight: 600, shadow: true });

  assert.equal(painted, true);
  const title = row.children[1];
  assert.equal(title.style.getPropertyValue("color"), "#5b8def");
  assert.equal(title.style.getPropertyValue("font-weight"), "600");
  assert.equal(title.style.getPropertyValue("text-shadow"), "0 0 4px #5b8def,1px 1px 2px rgba(0,0,0,.85)");
  // The status cell and the timestamp keep their own styles.
  assert.equal(row.children[0].style.getPropertyValue("color"), "");
  assert.equal(row.children[2].style.getPropertyValue("color"), "");
});

test("paintRow clears what it wrote before when the entry is empty", async () => {
  const row = stubRow("s1");
  paintRow(row, { color: "#5b8def", weight: 700 });
  const painted = paintRow(row, null);

  assert.equal(painted, false);
  const title = row.children[1];
  assert.equal(title.style.getPropertyValue("color"), "");
  assert.equal(title.style.getPropertyValue("font-weight"), "");
  assert.equal(title.style.getPropertyValue("text-shadow"), "");
});

test("paintRow reports failure for a row it cannot address", () => {
  assert.equal(paintRow(null, { color: "#5b8def" }), false);
  assert.equal(paintRow(stubRow("s1", 1), { color: "#5b8def" }), false);
});

test("rowElementOf finds the host row by its data-row-key handle", async () => {
  const row = stubRow("s_abc123");
  const { plugin: withDoc } = await loadClient({ document: stubDocument([row]) });
  const found = withDoc.__test.rowElementOf("s_abc123");
  assert.equal(found, row);
  assert.equal(withDoc.__test.rowElementOf("missing"), null);
});

test("the Chinese and English dictionaries carry the same key set", () => {
  const { zh, en } = plugin.__test.dictionaries;
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort());
  assert.ok(Object.keys(zh).length > 60);
});

test("workspaceTitleElementOf picks the label inside projectText", () => {
  const row = stubWorkspaceRow("w_1");
  // Third child (projectText) → its first child (the label).
  assert.equal(workspaceTitleElementOf(row), row.children[2].children[0]);
  // A session row must not be addressable through the workspace shape.
  assert.equal(workspaceTitleElementOf(stubRow("s1")), null);
  assert.equal(workspaceTitleElementOf(null), null);
  assert.equal(workspaceTitleElementOf(stubWorkspaceRow("w_1", 2)), null);

  const broken = stubWorkspaceRow("w_1");
  broken.children[2].children[0] = { tagName: "DIV", style: {} };
  assert.equal(workspaceTitleElementOf(broken), null);
});

test("paintWorkspaceRow writes the label style and leaves the glyph cells alone", () => {
  const row = stubWorkspaceRow("w_1");
  const painted = paintWorkspaceRow(row, { color: "#a371f7", glow: 0, weight: 700, shadow: false });

  assert.equal(painted, true);
  const label = row.children[2].children[0];
  assert.equal(label.style.getPropertyValue("color"), "#a371f7");
  assert.equal(label.style.getPropertyValue("font-weight"), "700");
  // The folder glyph and the chevron keep their own colours.
  assert.equal(row.children[0].style.getPropertyValue("color"), "");
  assert.equal(row.children[1].style.getPropertyValue("color"), "");
});

test("paintWorkspaceRow can tint the folder glyph on request", () => {
  const row = stubWorkspaceRow("w_1");
  paintWorkspaceRow(row, { color: "#a371f7", icon: true });
  assert.equal(row.children[0].style.getPropertyValue("color"), "#a371f7");
});

test("paintWorkspaceRow clears what it wrote before when the entry is empty", () => {
  const row = stubWorkspaceRow("w_1");
  paintWorkspaceRow(row, { color: "#a371f7", weight: 700 });
  assert.equal(paintWorkspaceRow(row, null), false);
  const label = row.children[2].children[0];
  assert.equal(label.style.getPropertyValue("color"), "");
  assert.equal(label.style.getPropertyValue("font-weight"), "");
});

test("paintWorkspaceRow reports failure for a row it cannot address", () => {
  assert.equal(paintWorkspaceRow(null, { color: "#a371f7" }), false);
  assert.equal(paintWorkspaceRow(stubWorkspaceRow("w_1", 2), { color: "#a371f7" }), false);
});

test("targetOfRowKey tells the two row kinds apart and skips the ungrouped bucket", () => {
  const config = plugin.__test.configInstance;
  config.actions.setStyle("s_1", { color: "#5b8def" });
  config.actions.setWorkspaceStyle("w_1", { color: "#3fb950" });

  const session = targetOfRowKey("session:s_1");
  assert.equal(session.kind, "session");
  assert.equal(session.id, "s_1");
  assert.equal(session.entry.color, "#5b8def");

  const workspace = targetOfRowKey("workspace:w_1");
  assert.equal(workspace.kind, "workspace");
  assert.equal(workspace.id, "w_1");
  assert.equal(workspace.entry.color, "#3fb950");

  // The ungrouped bucket's handle is the bare prefix: no id, nothing to paint.
  assert.equal(targetOfRowKey("workspace:"), null);
  assert.equal(targetOfRowKey("session:"), null);
  assert.equal(targetOfRowKey("overflow:abc"), null);

  config.actions.setStyle("s_1", null);
  config.actions.setWorkspaceStyle("w_1", null);
});

test("a full repaint covers both row shapes", async () => {
  const session = stubRow("s_1");
  const workspace = stubWorkspaceRow("w_1");
  const { plugin: withDoc } = await loadClient({ document: stubDocument([session, workspace]) });

  withDoc.__test.configInstance.actions.setStyle("s_1", { color: "#5b8def" });
  withDoc.__test.configInstance.actions.setWorkspaceStyle("w_1", { color: "#3fb950" });
  withDoc.__test.paintAllRows();

  assert.equal(session.children[1].style.getPropertyValue("color"), "#5b8def");
  assert.equal(workspace.children[2].children[0].style.getPropertyValue("color"), "#3fb950");

  // Unloading hands both shapes back untouched.
  withDoc.__test.clearAllRows();
  assert.equal(session.children[1].style.getPropertyValue("color"), "");
  assert.equal(workspace.children[2].children[0].style.getPropertyValue("color"), "");
});

test("applyWorkspaceStyle stores the entry and paints the row at once", async () => {
  const workspace = stubWorkspaceRow("w_9");
  const { plugin: withDoc } = await loadClient({ document: stubDocument([workspace]) });

  withDoc.__test.applyWorkspaceStyle("w_9", { color: "#f85149", glow: 0, weight: 600, shadow: false });
  assert.equal(withDoc.__test.configInstance.getSnapshot().workspaceStyling.w_9.color, "#f85149");
  assert.equal(workspace.children[2].children[0].style.getPropertyValue("color"), "#f85149");
  // The observer must wake up for workspace-only styles too.
  assert.equal(withDoc.__test.refreshPaintNeeded(), true);

  withDoc.__test.applyWorkspaceStyle("w_9", null);
  assert.equal(withDoc.__test.refreshPaintNeeded(), false);
  assert.equal(workspace.children[2].children[0].style.getPropertyValue("color"), "");
});

test("workspaceRowElementOf finds the host workspace row by its handle", async () => {
  const workspace = stubWorkspaceRow("w_abc123");
  const { plugin: withDoc } = await loadClient({ document: stubDocument([workspace]) });
  assert.equal(withDoc.__test.workspaceRowElementOf("w_abc123"), workspace);
  assert.equal(withDoc.__test.workspaceRowElementOf("missing"), null);
});

test("normalizeRule refuses a rule without a facet and one without an id", () => {
  assert.equal(normalizeRule(null), null);
  assert.equal(normalizeRule({}), null);
  // A rule that matches everything would colour every row on sight.
  assert.equal(normalizeRule({ id: "r1" }), null);
  assert.equal(normalizeRule({ id: "r1", match: "x" }).id, "r1");
});

test("normalizeRule keeps the facets it knows and drops the rest", () => {
  const rule = normalizeRule({
    id: "r1",
    match: "abc",
    matchMode: "regex",
    path: "/tmp",
    workspacePath: "/work",
    state: "running",
    order: 5,
    style: { color: "#5b8def" }
  });
  assert.equal(rule.matchMode, "regex");
  assert.equal(rule.state, "running");
  assert.equal(rule.order, 5);
  assert.equal(rule.enabled, true);
  assert.equal(rule.style.color, "#5b8def");

  // An unknown match mode falls back to a plain substring test.
  assert.equal(normalizeRule({ id: "r2", match: "a", matchMode: "fuzzy" }).matchMode, "contains");
  assert.equal(normalizeRule({ id: "r3", match: "a", state: "weird" }).state, "any");
});

test("normalizeRule rejects a regular expression that does not compile", () => {
  assert.equal(normalizeRule({ id: "r1", match: "(", matchMode: "regex" }), null);
  assert.equal(isValidRegex("("), false);
  assert.equal(isValidRegex("(a)"), true);
});

test("ruleMatches only looks at the facets the rule sets", () => {
  const rule = normalizeRule({ id: "r1", match: "报告" });
  assert.equal(ruleMatches(rule, { title: "月度报告" }), true);
  assert.equal(ruleMatches(rule, { title: "别的会话" }), false);
  // A title that is not set at all cannot contain the pattern.
  assert.equal(ruleMatches(rule, {}), false);
});

test("ruleMatches combines the facets with AND", () => {
  const rule = normalizeRule({ id: "r1", match: "报告", path: "/work", state: "running" });
  assert.equal(ruleMatches(rule, { title: "报告", cwd: "/work/x", state: "running" }), true);
  assert.equal(ruleMatches(rule, { title: "报告", cwd: "/other", state: "running" }), false);
  assert.equal(ruleMatches(rule, { title: "报告", cwd: "/work/x", state: "idle" }), false);
});

test("a disabled rule never matches", () => {
  const rule = normalizeRule({ id: "r1", match: "a", enabled: false });
  assert.equal(ruleMatches(rule, { title: "a" }), false);
});

test("matchRule picks the lowest order, then the lowest id", () => {
  const rules = [
    normalizeRule({ id: "b", match: "x", order: 10 }),
    normalizeRule({ id: "a", match: "x", order: 10 }),
    normalizeRule({ id: "c", match: "x", order: 1 })
  ];
  assert.equal(matchRule(rules, { title: "x" }).id, "c");
  assert.equal(matchRule(rules, { title: "y" }), null);
  assert.equal(matchRule([], { title: "x" }), null);
});

test("an explicit style always wins over a rule", () => {
  const rules = [normalizeRule({ id: "r1", match: "x", style: { color: "#f85149" } })];
  const own = { color: "#5b8def" };
  assert.equal(effectiveStyle(own, rules, { title: "x" }).color, "#5b8def");
  assert.equal(effectiveStyle(null, rules, { title: "x" }).color, "#f85149");
  assert.equal(effectiveStyle(null, [], { title: "x" }), null);
});

test("normalizePreset needs an id and a usable style", () => {
  assert.equal(normalizePreset(null), null);
  assert.equal(normalizePreset({ id: "p1" }), null);
  assert.equal(normalizePreset({ id: "p1", style: { color: "#5b8def" } }).name, "p1");
  // A user's own preset is never marked as built-in.
  assert.equal(normalizePreset({ id: "p1", style: { color: "#5b8def" } }).builtin, false);
});

test("the empty document carries every collection the feature needs", () => {
  const doc = emptyDocument();
  assert.equal(Object.keys(doc.styling).length, 0);
  assert.equal(Object.keys(doc.workspaceStyling).length, 0);
  assert.deepEqual(Array.from(doc.rules), []);
  assert.deepEqual(Array.from(doc.presets), []);
  assert.equal(doc.themePack, null);
  assert.equal(doc.options.badgeInRow, true);
});

test("normalizeDocument reads a v0.2 snapshot without a migration step", () => {
  const doc = normalizeDocument({
    styling: { s_1: { color: "#5b8def", glow: 4 } },
    workspaceStyling: { w_1: { color: "#3fb950" } }
  });
  assert.equal(doc.styling.s_1.color, "#5b8def");
  assert.equal(doc.workspaceStyling.w_1.color, "#3fb950");
  assert.deepEqual(Array.from(doc.rules), []);
  assert.deepEqual(Array.from(doc.presets), []);
  assert.equal(doc.themePack, null);
  assert.equal(doc.options.badgeInRow, true);
});

test("normalizeDocument drops unusable entries instead of storing them", () => {
  const doc = normalizeDocument({
    styling: { s_1: { color: "not-a-colour" }, s_2: { color: "#5b8def" } },
    rules: [{ id: "" }],
    presets: [{ id: "p1" }]
  });
  assert.equal(doc.styling.s_1, undefined);
  assert.equal(doc.styling.s_2.color, "#5b8def");
  assert.deepEqual(Array.from(doc.rules), []);
  assert.deepEqual(Array.from(doc.presets), []);
});

test("normalizeDocument keeps only the known options", () => {
  const doc = normalizeDocument({ options: { badgeInRow: false, nonsense: true } });
  assert.equal(doc.options.badgeInRow, false);
  assert.equal(doc.options.nonsense, undefined);
});

test("normalizeThemePack demands both schemes and an alias token", () => {
  assert.equal(normalizeThemePack(null), null);
  // A token without a dark value cannot be applied by the host.
  assert.equal(normalizeThemePack({ tokens: { "--dsw-alias-bg-base": { light: "#fff" } } }), null);
  // A token the host does not consume is dropped.
  assert.equal(normalizeThemePack({ tokens: { "--other-token": { light: "#fff", dark: "#000" } } }), null);
  const pack = normalizeThemePack({
    id: "custom",
    name: "我的主题包",
    tokens: { "--dsw-alias-bg-base": { light: "#ffffff", dark: "#000000" } }
  });
  assert.equal(pack.tokens["--dsw-alias-bg-base"].dark, "#000000");
  assert.equal(pack.name, "我的主题包");
});

test("sameStyle compares two entries by their normalised form", () => {
  assert.equal(sameStyle({ color: "#5B8DEF" }, { color: "#5b8def" }), true);
  assert.equal(sameStyle({ color: "#5b8def" }, { color: "#3fb950" }), false);
  assert.equal(sameStyle(null, null), true);
});

test("the state of a session comes from the host's own flags", () => {
  assert.equal(stateOfSummary({ running: true }, null), "running");
  assert.equal(stateOfSummary({ origin: "subagent" }, null), "subagent");
  assert.equal(stateOfSummary({ running: true, origin: "subagent" }, null), "running");
  assert.equal(stateOfSummary({}, { completionUnread: true }), "done");
  assert.equal(stateOfSummary({}, {}), "idle");
  assert.equal(stateOfSummary(null, null), "idle");
});

test("the fact layer reads the host's session and workspace snapshots", () => {
  plugin.__test.setFactSource("sessions", {
    list: {
      getSnapshot: () => ({
        phase: "ready",
        ids: ["s1"],
        byId: { s1: { displayTitle: "报告", cwd: "/work/a", running: false } }
      })
    }
  });
  plugin.__test.setFactSource("workspaces", {
    list: {
      getSnapshot: () => ({
        items: [{ workspaceId: "w1", path: "/work", title: "工作", sessionIds: ["s1"] }]
      })
    }
  });

  const facts = factsOfSession("s1");
  assert.equal(facts.title, "报告");
  assert.equal(facts.cwd, "/work/a");
  assert.equal(facts.workspaceId, "w1");
  assert.equal(facts.workspacePath, "/work");
  assert.equal(facts.state, "idle");

  plugin.__test.setFactSource("sessions", null);
  plugin.__test.setFactSource("workspaces", null);
});

test("the undo history restores the previous document", () => {
  const config = plugin.__test.configInstance;
  config.actions.setStyle("s_undo", { color: "#5b8def" });
  plugin.__test.pushHistory();
  config.actions.setStyle("s_undo", null);
  assert.equal(config.getSnapshot().styling.s_undo, undefined);

  assert.equal(plugin.__test.undo(), true);
  assert.equal(config.getSnapshot().styling.s_undo.color, "#5b8def");
  assert.equal(plugin.__test.canUndo(), false);
  assert.equal(plugin.__test.canRedo(), true);

  assert.equal(plugin.__test.redo(), true);
  assert.equal(config.getSnapshot().styling.s_undo, undefined);
});
