/**
 * `dsh-session-beautify` — browser half.
 *
 * Loaded by DSH's client module system, which serves this file at
 * `/plugins/dsh-session-beautify/client.js` and executes the `load({id, factory})`
 * call below. The factory body runs lazily on first materialization, so the
 * module registers a factory and nothing here runs at parse time.
 *
 * The bundle is hand-written in DSH's lazy-CJS dialect rather than produced by
 * a bundler, which keeps the plugin dependency-free and reviewable:
 *
 * - `require` resolves only the frozen platform table (React, the store, the
 *   component primitives). Those are exactly the specifiers used below.
 * - The module exports `apply` (the Cordis plugin body) and `inject`.
 *   `inject` is deliberately `[]`: services are acquired reactively inside
 *   `apply` with `ctx.inject`, so this entry can never leave the page boot
 *   waiting on a service it names, and a deployment missing an optional service
 *   degrades instead of failing the whole GUI's boot audit.
 *
 * What it does — v0.3.0
 *
 * The sidebar's session rows and workspace rows are drawn by DSH itself. This
 * plugin does not replace the sidebar and does not re-implement the tree — it
 * decorates the rows the host already draws.
 *
 * 1. **Per-row appearance.** Every session row and every workspace row can
 *    carry its own title style: colour, glow, font weight, drop shadow, italic,
 *    underline, strikethrough, letter spacing, monospace, a tinted pill
 *    background, opacity, and an emoji badge.
 * 2. **Rules.** Declarative rules colour rows automatically — by title
 *    substring or regular expression, by working-directory path, by workspace
 *    path, or by session state (running / idle / done / subagent). A rule is
 *    pure data; a session without an explicit style inherits the highest
 *    matching rule.
 * 3. **Presets.** Named style bundles ship with the plugin and can be saved
 *    from the dialog or edited.
 * 4. **Theme pack.** A curated token layer over the host's own palette
 *    (`--dsw-alias-*`), light and dark, applied through the host's `theme`
 *    service so it composes with the host's own theme the way the host
 *    intends.
 * 5. **Row decorations.** A badge after the timestamp, a colour dot before the
 *    title, a quick-action button in the row's hover strip, and a summary line
 *    in the row's hover card.
 * 6. **Settings page.** `settings.section` carries a page with presets, rules,
 *    the theme pack, import/export, statistics and undo/redo.
 * 7. **Import / export.** The whole configuration is one JSON document that can
 *    be exported to a file or the clipboard and imported back.
 *
 * Surface it contributes:
 *
 * | Seat | Purpose |
 * |---|---|
 * | `sidebar.workspaces.session.menu.item` | 自定义外观 for session rows (order 450) |
 * | `shell.overlay` | the appearance dialog and the rules/preset overlays |
 * | `contextMenus` (target `workspace`) | 自定义外观 for workspace rows (order 250) |
 * | `contextMenu.icon` (key `session-beautify.appearance`) | the workspace menu glyph |
 * | `sidebar.session.row.trailing` | the per-row badge |
 * | `sidebar.session.row.leading` | the per-row colour dot |
 * | `sidebar.workspaces.session.row.action` | the quick-appearance button |
 * | `sidebar.session.row.hover` | the hover-card summary line |
 * | `settings.section` | the plugin's settings page (order 78) |
 *
 * Deliberately not implemented:
 *
 * - **Replacing the host's row markup** — the host owns the tree; the plugin
 *   only writes inline styles onto the title cell and paints decorations into
 *   the seats the host offers.
 * - **Font outline** — a text stroke bleeds into the neighbouring meta cells
 *   (the timestamp), which then need a reset rule to stay readable.
 *
 * @module dsh-session-beautify/client
 */

window.__ModuleLoader__.load({
  id: "dsh-session-beautify",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

    const React = require("react");
    const primitives = require("@deepseek-ai/dsh-client-ui-primitives");
    const clientStore = require("@deepseek-ai/dsh-client-store");

    const h = React.createElement;
    const { useState } = React;
    const { MenuItemButton, Modal, Button } = primitives;

    /** Locale namespace this plugin's dictionary is registered under. */
    const NS = "sessionBeautify";

    /**
     * Browser-local key the whole configuration is persisted under.
     *
     * The key is unchanged since v0.2.0 on purpose: the v0.3.0 document is a
     * superset of the v0.2.0 one (the two style tables keep their names and
     * their entries keep their meaning), so an existing installation keeps its
     * colours without a migration step.
     */
    const STORE_KEY = "dsh.sessionBeautify.styling.v1";

    /** Version of the persisted document; bumped when the shape changes. */
    const DOC_VERSION = 3;

    /**
     * Icon key the workspace menu action names and the `contextMenu.icon` seat
     * answers. The shared popup renders a keyed glyph (not a component prop), so
     * one key has to be shared between the contribution and the registration.
     */
    const WORKSPACE_ICON_KEY = "session-beautify.appearance";

    /** Contribution id of the workspace menu entry (unique within its target). */
    const WORKSPACE_MENU_ID = "session-beautify.workspaceAppearance";

    /**
     * The host's per-row handle prefix. Every session row the host renders
     * carries `data-row-key="session:<id>"`; that attribute is the only stable
     * way to address a row from outside the host's own render.
     */
    const ROW_KEY_PREFIX = "session:";

    /**
     * The same handle on a workspace row: `data-row-key="workspace:<workspaceId>"`.
     * Its value is the Workspace id (the tree's group key), not the path, so a
     * renamed workspace keeps its style. The ungrouped bucket's key is the bare
     * prefix (its group key is the empty string) and is never painted.
     */
    const WORKSPACE_ROW_KEY_PREFIX = "workspace:";

    /** The attribute the host puts the row handle on. */
    const ROW_KEY_ATTR = "data-row-key";

    /** Longest glow radius the dialog offers. */
    const GLOW_MAX = 14;

    /** Font weights the dialog offers. */
    const WEIGHTS = [400, 500, 600, 700];

    /** Letter-spacing values the dialog offers, in px. */
    const SPACINGS = [0, 0.5, 1, 2];

    /** Opacity values the dialog offers. */
    const OPACITIES = [1, 0.85, 0.7, 0.5];

    /** Colour swatches offered by the dialog; the first entry means "no colour". */
    const SWATCHES = [
      "",
      "#5b8def",
      "#3fb950",
      "#d29922",
      "#f85149",
      "#a371f7",
      "#39c5cf",
      "#ec6cb9",
      "#ff9f45",
      "#6e7681"
    ];

    /** How many undo steps the history keeps. */
    const HISTORY_LIMIT = 50;

    //#region pure: colour utilities

    /**
     * Parse a six-digit hex colour into its channels.
     *
     * @param {string|null|undefined} hex - the colour.
     * @returns {[number,number,number]|null} the channels, or null when unparseable.
     */
    function colorToRgb(hex) {
      if (typeof hex !== "string") return null;
      const match = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
      if (!match) return null;
      const value = parseInt(match[1], 16);
      return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
    }

    /**
     * Render three channels back into a six-digit hex colour.
     *
     * @param {number} r - red channel.
     * @param {number} g - green channel.
     * @param {number} b - blue channel.
     * @returns {string} the hex colour.
     */
    function rgbToHex(r, g, b) {
      const channel = (value) =>
        Math.max(0, Math.min(255, Math.round(Number(value) || 0)))
          .toString(16)
          .padStart(2, "0");
      return "#" + channel(r) + channel(g) + channel(b);
    }

    /**
     * Relative luminance of an sRGB colour (WCAG 2.1 definition).
     *
     * @param {[number,number,number]} rgb - the channels.
     * @returns {number} the luminance, 0 (black) to 1 (white).
     */
    function relativeLuminance(rgb) {
      const channel = (value) => {
        const raw = Math.max(0, Math.min(255, value)) / 255;
        return raw <= 0.03928 ? raw / 12.92 : Math.pow((raw + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
    }

    /**
     * Contrast ratio between two colours (WCAG 2.1 definition).
     *
     * @param {[number,number,number]} a - the first colour.
     * @param {[number,number,number]} b - the second colour.
     * @returns {number} the ratio, 1 to 21.
     */
    function contrastRatio(a, b) {
      const first = relativeLuminance(a);
      const second = relativeLuminance(b);
      const lighter = Math.max(first, second);
      const darker = Math.min(first, second);
      return (lighter + 0.05) / (darker + 0.05);
    }

    /**
     * Mix two colours in RGB space.
     *
     * @param {[number,number,number]} a - the first colour.
     * @param {[number,number,number]} b - the second colour.
     * @param {number} amount - how much of `b` to take, 0 to 1.
     * @returns {[number,number,number]} the mixed colour.
     */
    function mixColors(a, b, amount) {
      const t = Math.max(0, Math.min(1, Number(amount) || 0));
      return [
        Math.round(a[0] + (b[0] - a[0]) * t),
        Math.round(a[1] + (b[1] - a[1]) * t),
        Math.round(a[2] + (b[2] - a[2]) * t)
      ];
    }

    /**
     * Push a colour away from a background until it is readable on it.
     *
     * The direction depends on the scheme: on a light background a colour is
     * darkened, on a dark background it is lightened. This is what "auto"
     * colour means in the dialog — one stored hue, two readable renderings.
     *
     * @param {[number,number,number]} rgb - the colour to adapt.
     * @param {[number,number,number]} background - the background it sits on.
     * @param {number} minRatio - the contrast ratio to reach.
     * @param {string} scheme - 'light' or 'dark'.
     * @returns {[number,number,number]} the adapted colour.
     */
    function adaptColor(rgb, background, minRatio, scheme) {
      const target = scheme === "dark" ? [255, 255, 255] : [0, 0, 0];
      let current = rgb;
      if (contrastRatio(current, background) >= minRatio) return current;
      for (let step = 0; step < 20; step += 1) {
        current = mixColors(current, target, 0.12);
        if (contrastRatio(current, background) >= minRatio) return current;
      }
      return current;
    }

    /**
     * Hex colour with an alpha channel, in `rgba()` notation.
     *
     * @param {string} hex - the colour.
     * @param {number} alpha - the alpha, 0 to 1.
     * @returns {string|null} the rgba() string, or null when the colour is unparseable.
     */
    function colorToRgba(hex, alpha) {
      const rgb = colorToRgb(hex);
      if (!rgb) return null;
      const a = Math.max(0, Math.min(1, Number(alpha) || 0));
      return "rgba(" + rgb[0] + "," + rgb[1] + "," + rgb[2] + "," + a + ")";
    }

    //#endregion

    //#region pure: the appearance model

    /**
     * A stored per-row style. Every field is optional; a missing field means
     * "not set", never "reset to a default".
     *
     * @typedef {object} StyleEntry
     * @property {string} [color] - hex colour of the title text.
     * @property {boolean} [auto] - adapt the colour to the light/dark scheme.
     * @property {number} [glow] - text-shadow blur radius in px (0..14).
     * @property {number} [weight] - font weight (400..700).
     * @property {boolean} [shadow] - drop shadow behind the text.
     * @property {boolean} [italic] - italic title.
     * @property {boolean} [underline] - underlined title.
     * @property {boolean} [strike] - struck-through title.
     * @property {number} [spacing] - letter spacing in px (0..2).
     * @property {boolean} [mono] - monospace title.
     * @property {string} [background] - hex colour of the title pill.
     * @property {number} [opacity] - title opacity (0.5..1).
     * @property {string} [badge] - emoji badge shown after the timestamp.
     * @property {boolean} [icon] - paint the folder glyph in the title colour.
     */

    /**
     * Normalise a style entry before it is stored.
     *
     * Invalid values are dropped and ranged values are clamped; an entry that
     * carries nothing worth keeping becomes null, which the store reads as
     * "remove this row's style".
     *
     * @param {StyleEntry|null|undefined} entry - the draft.
     * @returns {StyleEntry|null} the storable entry, or null for "no style".
     */
    function normalizeStyle(entry) {
      if (!entry || typeof entry !== "object") return null;
      const rawColor = typeof entry.color === "string" ? entry.color.trim() : "";
      const color = /^#[0-9a-fA-F]{6}$/.test(rawColor) ? rawColor.toLowerCase() : "";
      const rawBackground = typeof entry.background === "string" ? entry.background.trim() : "";
      const background = /^#[0-9a-fA-F]{6}$/.test(rawBackground) ? rawBackground.toLowerCase() : "";
      // A glow borrows the text colour, so a glow without a colour can never be
      // applied. Keeping it would store a style that does nothing.
      const glow = color === "" ? 0 : Math.max(0, Math.min(GLOW_MAX, Math.floor(Number(entry.glow) || 0)));
      const rawWeight = Number(entry.weight) || 0;
      const weight = WEIGHTS.includes(rawWeight) ? rawWeight : 0;
      const rawSpacing = Number(entry.spacing) || 0;
      const spacing = SPACINGS.includes(rawSpacing) ? rawSpacing : 0;
      const rawOpacity = Number(entry.opacity);
      const opacity = OPACITIES.includes(rawOpacity) ? rawOpacity : 1;
      const shadow = entry.shadow === true;
      const italic = entry.italic === true;
      const underline = entry.underline === true;
      const strike = entry.strike === true;
      const mono = entry.mono === true;
      const icon = entry.icon === true;
      const auto = entry.auto === true && color !== "";
      const rawBadge = typeof entry.badge === "string" ? entry.badge.trim() : "";
      const badge = rawBadge === "" ? "" : Array.from(rawBadge).slice(0, 4).join("");
      if (
        color === "" &&
        background === "" &&
        glow === 0 &&
        weight === 0 &&
        spacing === 0 &&
        opacity === 1 &&
        badge === "" &&
        !shadow &&
        !italic &&
        !underline &&
        !strike &&
        !mono &&
        !icon
      ) {
        return null;
      }
      return { color, auto, glow, weight, spacing, opacity, background, badge, shadow, italic, underline, strike, mono, icon };
    }

    /**
     * The background colour a row title sits on, in the given scheme.
     *
     * The host's own token is read when the DOM allows it; the constants below
     * are the fallback for a documentless composition (tests, early boot).
     *
     * @param {string} scheme - 'light' or 'dark'.
     * @returns {[number,number,number]} the background colour.
     */
    function backgroundOf(scheme) {
      if (typeof document !== "undefined" && typeof getComputedStyle === "function") {
        try {
          const raw = getComputedStyle(document.documentElement).getPropertyValue("--dsw-alias-bg-base");
          const parsed = colorToRgb(raw.trim());
          if (parsed) return parsed;
        } catch {
          // A documentless or mid-teardown document has no computed style.
        }
      }
      return scheme === "dark" ? [31, 32, 35] : [247, 248, 250];
    }

    /**
     * The colour scheme currently in force.
     *
     * The host marks its dark palette with `body[data-ds-dark-theme]`; the
     * theme service reports the same fact in its snapshots.
     *
     * @returns {string} 'light' or 'dark'.
     */
    function currentScheme() {
      if (
        typeof document !== "undefined" &&
        document.body &&
        typeof document.body.hasAttribute === "function" &&
        document.body.hasAttribute("data-ds-dark-theme")
      ) {
        return "dark";
      }
      // The theme service is the authority when it is available: it knows the
      // resolved scheme even before the host has written its body attribute.
      if (themeRuntime && typeof themeRuntime.getTheme === "function") {
        try {
          const snapshot = themeRuntime.getTheme();
          if (snapshot && snapshot.active && snapshot.active.colorScheme === "dark") return "dark";
          if (snapshot && snapshot.active && snapshot.active.colorScheme === "light") return "light";
        } catch {
          // A theme service that is being torn down has no snapshot.
        }
      }
      return activeScheme === "dark" ? "dark" : "light";
    }

    /** The scheme the theme service last reported. */
    let activeScheme = "light";

    /**
     * Resolve a stored colour into the colour to render.
     *
     * With `auto` on, the colour is pushed away from the background until it
     * reaches a readable contrast; without it, the stored hex is used as is.
     *
     * @param {string} hex - the stored colour.
     * @param {boolean} auto - whether the colour adapts to the scheme.
     * @param {string} scheme - 'light' or 'dark'.
     * @returns {string} the hex colour to render.
     */
    function resolveColor(hex, auto, scheme) {
      const rgb = colorToRgb(hex);
      if (!rgb) return "";
      if (!auto) return rgbToHex(rgb[0], rgb[1], rgb[2]);
      const adapted = adaptColor(rgb, backgroundOf(scheme), 3, scheme);
      return rgbToHex(adapted[0], adapted[1], adapted[2]);
    }

    /**
     * Turn a stored entry into the inline style object the row title carries.
     *
     * The fields are independent on purpose: a user who only picks a font weight
     * and never touches the colour still gets the weight. (The glow is the one
     * exception — a glow has no colour of its own, it borrows the text colour,
     * so it is only emitted when there is a colour to borrow.)
     *
     * @param {StyleEntry|null|undefined} entry - the stored entry.
     * @param {string} [scheme] - the colour scheme to resolve against.
     * @returns {object|null} inline style, or null when nothing should be applied.
     */
    function toRowStyle(entry, scheme) {
      const style = normalizeStyle(entry);
      if (!style) return null;
      const mode = scheme || currentScheme();
      const out = {};
      const color = resolveColor(style.color, style.auto, mode);
      if (color) out.color = color;
      if (style.weight) out.fontWeight = style.weight;
      if (style.italic) out.fontStyle = "italic";
      if (style.mono) out.fontFamily = "var(--dsh-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace)";
      if (style.spacing) out.letterSpacing = style.spacing + "px";
      if (style.opacity !== 1) out.opacity = String(style.opacity);
      const decorations = [];
      if (style.underline) decorations.push("underline");
      if (style.strike) decorations.push("line-through");
      if (decorations.length > 0) out.textDecoration = decorations.join(" ");
      if (style.background) {
        const rgba = colorToRgba(style.background, 0.18);
        if (rgba) {
          out.backgroundColor = rgba;
          out.borderRadius = "4px";
          // Negative margins keep the pill from shifting the row's layout.
          out.padding = "0 4px";
          out.margin = "0 -4px";
        }
      }
      const shadows = [];
      if (style.glow > 0 && color) shadows.push("0 0 " + Math.min(GLOW_MAX, style.glow) + "px " + color);
      if (style.shadow) shadows.push("1px 1px 2px rgba(0,0,0,.85)");
      if (shadows.length > 0) out.textShadow = shadows.join(",");
      return Object.keys(out).length > 0 ? out : null;
    }

    //#endregion

    //#region pure: rules

    /**
     * A declarative rule that colours rows automatically.
     *
     * A rule matches on one of five facets; every facet left unset matches
     * everything. Rules are pure data — no code, no evaluation beyond a regular
     * expression or a substring test.
     *
     * @typedef {object} StyleRule
     * @property {string} id - rule id.
     * @property {boolean} [enabled] - whether the rule is active.
     * @property {string} [name] - human label shown in the settings page.
     * @property {string} [match] - title substring or regular expression.
     * @property {string} [matchMode] - 'contains' (default) or 'regex'.
     * @property {string} [path] - working-directory path substring.
     * @property {string} [workspacePath] - workspace path substring.
     * @property {string} [state] - 'running' | 'idle' | 'done' | 'subagent' | 'any'.
     * @property {number} [order] - lower numbers win; ties broken by id.
     * @property {StyleEntry} [style] - the style the rule applies.
     */

    /** The states a rule can match on. */
    const RULE_STATES = ["any", "running", "idle", "done", "subagent"];

    /** How a rule matches a title. */
    const RULE_MATCH_MODES = ["contains", "regex"];

    /**
     * Normalise a rule before it is stored.
     *
     * @param {StyleRule|null|undefined} rule - the draft.
     * @returns {StyleRule|null} the storable rule, or null when it is not usable.
     */
    function normalizeRule(rule) {
      if (!rule || typeof rule !== "object") return null;
      const id = typeof rule.id === "string" && rule.id !== "" ? rule.id : "";
      if (!id) return null;
      const matchMode = RULE_MATCH_MODES.includes(rule.matchMode) ? rule.matchMode : "contains";
      const state = RULE_STATES.includes(rule.state) ? rule.state : "any";
      const style = normalizeStyle(rule.style);
      const match = typeof rule.match === "string" ? rule.match : "";
      const path = typeof rule.path === "string" ? rule.path : "";
      const workspacePath = typeof rule.workspacePath === "string" ? rule.workspacePath : "";
      // A rule with no facet at all would colour every row on sight; that is
      // never what the user meant, so it is not stored.
      if (match === "" && path === "" && workspacePath === "" && state === "any") return null;
      if (matchMode === "regex" && match !== "") {
        try {
          new RegExp(match);
        } catch {
          return null;
        }
      }
      return {
        id,
        enabled: rule.enabled !== false,
        name: typeof rule.name === "string" ? rule.name : "",
        match,
        matchMode,
        path,
        workspacePath,
        state,
        order: Number.isFinite(Number(rule.order)) ? Number(rule.order) : 100,
        style
      };
    }

    /**
     * Whether a rule's regular expression is valid.
     *
     * @param {string} pattern - the pattern.
     * @returns {boolean} true when it compiles.
     */
    function isValidRegex(pattern) {
      if (typeof pattern !== "string" || pattern === "") return true;
      try {
        new RegExp(pattern);
        return true;
      } catch {
        return false;
      }
    }

    /**
     * The facts a rule is matched against.
     *
     * @typedef {object} RuleFacts
     * @property {string} [title] - the row's title.
     * @property {string} [cwd] - the session's working directory.
     * @property {string} [workspacePath] - the workspace's path.
     * @property {string} [state] - 'running' | 'idle' | 'done' | 'subagent'.
     */

    /**
     * Whether one rule matches a set of facts.
     *
     * Every facet the rule sets must match; facets it leaves unset are
     * ignored. A rule whose regular expression does not compile never matches.
     *
     * @param {StyleRule} rule - the normalised rule.
     * @param {RuleFacts} facts - the facts of the row.
     * @returns {boolean} true when the rule applies.
     */
    function ruleMatches(rule, facts) {
      if (!rule || rule.enabled === false) return false;
      const row = facts || {};
      if (rule.match !== "") {
        const title = String(row.title || "");
        if (rule.matchMode === "regex") {
          let pattern;
          try {
            pattern = new RegExp(rule.match);
          } catch {
            return false;
          }
          if (!pattern.test(title)) return false;
        } else if (!title.includes(rule.match)) {
          return false;
        }
      }
      if (rule.path !== "" && !String(row.cwd || "").includes(rule.path)) return false;
      if (rule.workspacePath !== "" && !String(row.workspacePath || "").includes(rule.workspacePath)) return false;
      if (rule.state !== "any" && String(row.state || "any") !== rule.state) return false;
      return true;
    }

    /**
     * The first rule that matches, in priority order.
     *
     * Priority is the rule's `order` ascending, then its id ascending — so the
     * order is total and does not depend on the order the rules were created
     * in.
     *
     * @param {StyleRule[]} rules - the normalised rules.
     * @param {RuleFacts} facts - the facts of the row.
     * @returns {StyleRule|null} the winning rule, or null.
     */
    function matchRule(rules, facts) {
      const list = Array.isArray(rules) ? rules.filter((rule) => rule && rule.enabled !== false) : [];
      if (list.length === 0) return null;
      const sorted = list.slice().sort((a, b) => {
        const orderA = Number(a.order) || 0;
        const orderB = Number(b.order) || 0;
        if (orderA !== orderB) return orderA - orderB;
        return String(a.id).localeCompare(String(b.id));
      });
      for (const rule of sorted) {
        if (ruleMatches(rule, facts)) return rule;
      }
      return null;
    }

    /**
     * The style a row shows: its own explicit style, else the winning rule's.
     *
     * @param {StyleEntry|null} own - the row's explicit style.
     * @param {StyleRule[]} rules - the normalised rules.
     * @param {RuleFacts} facts - the facts of the row.
     * @returns {StyleEntry|null} the effective style.
     */
    function effectiveStyle(own, rules, facts) {
      if (own) return own;
      const rule = matchRule(rules, facts);
      return rule && rule.style ? rule.style : null;
    }

    //#endregion

    //#region pure: presets

    /**
     * A named style bundle: one style plus the metadata the settings page
     * shows.
     *
     * @typedef {object} StylePreset
     * @property {string} id - preset id.
     * @property {string} name - display name.
     * @property {boolean} [builtin] - whether the plugin ships it.
     * @property {StyleEntry} [style] - the style the preset carries.
     */

    /**
     * The presets the plugin ships with.
     *
     * Each one is a small, complete look — a colour with the matching weight,
     * glow or decoration — so a user can apply a preset in one click and then
     * adjust it.
     */
    const BUILTIN_PRESETS = [
      { id: "builtin-blue", name: "经典蓝", builtin: true, style: { color: "#5b8def", glow: 4, weight: 500, auto: true } },
      { id: "builtin-green", name: "沉稳绿", builtin: true, style: { color: "#3fb950", glow: 3, weight: 500, auto: true } },
      { id: "builtin-amber", name: "提醒橙", builtin: true, style: { color: "#d29922", glow: 4, weight: 600, auto: true } },
      { id: "builtin-red", name: "重要红", builtin: true, style: { color: "#f85149", glow: 5, weight: 700, auto: true } },
      { id: "builtin-purple", name: "专注紫", builtin: true, style: { color: "#a371f7", glow: 4, weight: 600, auto: true } },
      { id: "builtin-cyan", name: "冷色青", builtin: true, style: { color: "#39c5cf", glow: 3, weight: 500, auto: true } },
      { id: "builtin-pink", name: "柔和粉", builtin: true, style: { color: "#ec6cb9", glow: 4, weight: 500, auto: true } },
      { id: "builtin-grey", name: "低调灰", builtin: true, style: { color: "#6e7681", glow: 0, weight: 500, auto: true } },
      { id: "builtin-bold", name: "加粗", builtin: true, style: { color: "", weight: 700 } },
      { id: "builtin-italic", name: "斜体", builtin: true, style: { color: "", italic: true } },
      { id: "builtin-underline", name: "下划线", builtin: true, style: { color: "", underline: true } },
      { id: "builtin-strike", name: "删除线", builtin: true, style: { color: "", strike: true } },
      { id: "builtin-mono", name: "等宽", builtin: true, style: { color: "", mono: true } },
      { id: "builtin-pill", name: "胶囊底色", builtin: true, style: { color: "#5b8def", background: "#5b8def", auto: true } }
    ];

    /**
     * Normalise a preset before it is stored.
     *
     * @param {StylePreset|null|undefined} preset - the draft.
     * @returns {StylePreset|null} the storable preset, or null.
     */
    function normalizePreset(preset) {
      if (!preset || typeof preset !== "object") return null;
      const id = typeof preset.id === "string" && preset.id !== "" ? preset.id : "";
      if (!id) return null;
      const name = typeof preset.name === "string" && preset.name !== "" ? preset.name : id;
      const style = normalizeStyle(preset.style);
      if (!style) return null;
      return { id, name, builtin: false, style };
    }

    //#endregion

    //#region pure: the persisted document

    /**
     * The empty persisted document.
     *
     * @returns {object} a fresh document.
     */
    function emptyDocument() {
      return {
        version: DOC_VERSION,
        styling: {},
        workspaceStyling: {},
        rules: [],
        presets: [],
        themePack: null,
        options: {
          badgeInRow: true,
          dotInRow: false,
          quickAction: true,
          hoverSummary: false,
          autoScheme: true
        }
      };
    }

    /**
     * Normalise a persisted document.
     *
     * A document written by v0.2.x has no rules, presets or theme pack; it is
     * read as a v0.3 document with empty collections, so an old installation
     * keeps its colours without a migration step.
     *
     * @param {object|null|undefined} raw - the persisted value.
     * @returns {object} the document.
     */
    function normalizeDocument(raw) {
      const base = emptyDocument();
      if (!raw || typeof raw !== "object") return base;
      const styling = {};
      if (raw.styling && typeof raw.styling === "object") {
        for (const [id, entry] of Object.entries(raw.styling)) {
          const style = normalizeStyle(entry);
          if (style) styling[id] = style;
        }
      }
      const workspaceStyling = {};
      if (raw.workspaceStyling && typeof raw.workspaceStyling === "object") {
        for (const [id, entry] of Object.entries(raw.workspaceStyling)) {
          const style = normalizeStyle(entry);
          if (style) workspaceStyling[id] = style;
        }
      }
      const rules = [];
      if (Array.isArray(raw.rules)) {
        for (const rule of raw.rules) {
          const normalized = normalizeRule(rule);
          if (normalized) rules.push(normalized);
        }
      }
      const presets = [];
      if (Array.isArray(raw.presets)) {
        for (const preset of raw.presets) {
          const normalized = normalizePreset(preset);
          if (normalized) presets.push(normalized);
        }
      }
      const options = { ...base.options };
      if (raw.options && typeof raw.options === "object") {
        for (const key of Object.keys(base.options)) {
          if (typeof raw.options[key] === "boolean") options[key] = raw.options[key];
        }
      }
      const themePack = normalizeThemePack(raw.themePack);
      return { version: DOC_VERSION, styling, workspaceStyling, rules, presets, themePack, options };
    }

    /**
     * Normalise a theme pack.
     *
     * A pack is a table of token names to a light value and a dark value; both
     * modes are mandatory, exactly like the host's own override contract.
     *
     * @param {object|null|undefined} raw - the draft.
     * @returns {object|null} the storable pack, or null.
     */
    function normalizeThemePack(raw) {
      if (!raw || typeof raw !== "object") return null;
      const tokens = {};
      const source = raw.tokens && typeof raw.tokens === "object" ? raw.tokens : {};
      for (const [name, value] of Object.entries(source)) {
        if (typeof value !== "object" || value === null) continue;
        const light = typeof value.light === "string" ? value.light : "";
        const dark = typeof value.dark === "string" ? value.dark : "";
        if (light === "" || dark === "") continue;
        if (!name.startsWith("--dsw-alias-") && !name.startsWith("--dsw-specific-")) continue;
        tokens[name] = { light, dark };
      }
      if (Object.keys(tokens).length === 0) return null;
      return { id: typeof raw.id === "string" ? raw.id : "custom", name: typeof raw.name === "string" ? raw.name : "自定义主题包", tokens };
    }

    /**
     * The theme packs the plugin ships with.
     *
     * Each pack only overrides alias tokens the host itself declares, so a
     * pack never lands on a token the host does not consume.
     */
    const BUILTIN_THEME_PACKS = [
      {
        id: "pack-midnight",
        name: "午夜蓝",
        tokens: {
          "--dsw-alias-bg-base": { light: "#f4f6fb", dark: "#0f1218" },
          "--dsw-alias-bg-layer-1": { light: "#ffffff", dark: "#181c25" },
          "--dsw-alias-bg-layer-2": { light: "#eef1f7", dark: "#20252f" },
          "--dsw-alias-bg-overlay": { light: "#ffffff", dark: "#222834" },
          "--dsw-alias-border-l1": { light: "#e2e7f0", dark: "#2b3140" },
          "--dsw-alias-border-l2": { light: "#cdd5e3", dark: "#3a4152" },
          "--dsw-alias-brand-primary": { light: "#4a7fe0", dark: "#6d9bff" },
          "--dsw-alias-label-primary": { light: "#1a2030", dark: "#e8ecf5" },
          "--dsw-alias-label-secondary": { light: "#5a6478", dark: "#9aa4b8" }
        }
      },
      {
        id: "pack-ink",
        name: "墨水灰",
        tokens: {
          "--dsw-alias-bg-base": { light: "#f6f6f5", dark: "#1b1b1a" },
          "--dsw-alias-bg-layer-1": { light: "#ffffff", dark: "#242422" },
          "--dsw-alias-bg-layer-2": { light: "#eeeeec", dark: "#2c2c2a" },
          "--dsw-alias-bg-overlay": { light: "#ffffff", dark: "#2e2e2c" },
          "--dsw-alias-border-l1": { light: "#e5e5e2", dark: "#333331" },
          "--dsw-alias-border-l2": { light: "#cfcfcb", dark: "#454543" },
          "--dsw-alias-brand-primary": { light: "#3f3f3c", dark: "#d8d8d4" },
          "--dsw-alias-label-primary": { light: "#202020", dark: "#ececeb" },
          "--dsw-alias-label-secondary": { light: "#63635f", dark: "#a3a39f" }
        }
      },
      {
        id: "pack-forest",
        name: "林间绿",
        tokens: {
          "--dsw-alias-bg-base": { light: "#f3f8f4", dark: "#101714" },
          "--dsw-alias-bg-layer-1": { light: "#ffffff", dark: "#18221d" },
          "--dsw-alias-bg-layer-2": { light: "#e9f2ec", dark: "#1f2b25" },
          "--dsw-alias-bg-overlay": { light: "#ffffff", dark: "#213029" },
          "--dsw-alias-border-l1": { light: "#d9e8de", dark: "#2a3a32" },
          "--dsw-alias-border-l2": { light: "#bfd7c8", dark: "#3b5046" },
          "--dsw-alias-brand-primary": { light: "#2f9e63", dark: "#4ecb8b" },
          "--dsw-alias-label-primary": { light: "#16221c", dark: "#e4efe8" },
          "--dsw-alias-label-secondary": { light: "#4f6359", dark: "#94a89e" }
        }
      }
    ];

    //#endregion

    //#region pure: session facts

    /**
     * The facts the rules match on, for one session.
     *
     * @typedef {object} SessionFacts
     * @property {string} title - the session's display title.
     * @property {string} cwd - the session's working directory.
     * @property {string} workspacePath - the path of the workspace owning it.
     * @property {string} state - 'running' | 'idle' | 'done' | 'subagent'.
     */

    //#endregion

    //#region stores

    /**
     * The persisted configuration.
     *
     * One store holds the whole document — the two style tables, the rules,
     * the presets, the theme pack and the options — because they are one
     * feature: a user who exports a configuration expects one document, and a
     * user who imports one expects the whole thing to land.
     *
     * The persisted key is the one v0.2.x wrote. The v0.3 document is a
     * superset of that one, so an existing installation keeps its colours
     * without a migration step: `normalizeDocument` reads the older shape and
     * fills in the new collections.
     */
    const configHandle = clientStore.defineStore({
      init: () => emptyDocument(),
      persist: STORE_KEY,
      actions: {
        /**
         * Store or remove one session's style.
         *
         * @param {object} draft - the store draft.
         * @param {string} sessionId - the session id.
         * @param {StyleEntry|null} entry - the entry; null removes it.
         */
        setStyle: (draft, sessionId, entry) => {
          const doc = ensureDocument(draft);
          const style = normalizeStyle(entry);
          if (style) doc.styling[sessionId] = style;
          else delete doc.styling[sessionId];
        },
        /**
         * Store or remove one workspace's style.
         *
         * @param {object} draft - the store draft.
         * @param {string} workspaceId - the workspace id.
         * @param {StyleEntry|null} entry - the entry; null removes it.
         */
        setWorkspaceStyle: (draft, workspaceId, entry) => {
          const doc = ensureDocument(draft);
          const style = normalizeStyle(entry);
          if (style) doc.workspaceStyling[workspaceId] = style;
          else delete doc.workspaceStyling[workspaceId];
        },
        /**
         * Replace the rule list.
         *
         * @param {object} draft - the store draft.
         * @param {StyleRule[]} rules - the rules.
         */
        setRules: (draft, rules) => {
          const doc = ensureDocument(draft);
          const next = [];
          for (const rule of Array.isArray(rules) ? rules : []) {
            const normalized = normalizeRule(rule);
            if (normalized) next.push(normalized);
          }
          doc.rules = next;
        },
        /**
         * Replace the user preset list.
         *
         * @param {object} draft - the store draft.
         * @param {StylePreset[]} presets - the presets.
         */
        setPresets: (draft, presets) => {
          const doc = ensureDocument(draft);
          const next = [];
          for (const preset of Array.isArray(presets) ? presets : []) {
            const normalized = normalizePreset(preset);
            if (normalized) next.push(normalized);
          }
          doc.presets = next;
        },
        /**
         * Store the active theme pack (or none).
         *
         * @param {object} draft - the store draft.
         * @param {object|null} pack - the pack.
         */
        setThemePack: (draft, pack) => {
          const doc = ensureDocument(draft);
          doc.themePack = normalizeThemePack(pack);
        },
        /**
         * Flip one option.
         *
         * @param {object} draft - the store draft.
         * @param {string} key - the option key.
         * @param {boolean} value - the value.
         */
        setOption: (draft, key, value) => {
          const doc = ensureDocument(draft);
          if (Object.prototype.hasOwnProperty.call(doc.options, key)) doc.options[key] = value === true;
        },
        /**
         * Replace the whole document (an import, or an undo).
         *
         * @param {object} draft - the store draft.
         * @param {object} document - the document.
         */
        replaceDocument: (draft, document) => {
          const doc = ensureDocument(draft);
          const normalized = normalizeDocument(document);
          doc.version = normalized.version;
          doc.styling = normalized.styling;
          doc.workspaceStyling = normalized.workspaceStyling;
          doc.rules = normalized.rules;
          doc.presets = normalized.presets;
          doc.themePack = normalized.themePack;
          doc.options = normalized.options;
        }
      }
    });

    /**
     * Normalise the draft in place and return it.
     *
     * Every action starts here, so the persisted document is always a complete
     * v3 document — even when the browser handed the store a v0.2 snapshot.
     *
     * @param {object} draft - the store draft.
     * @returns {object} the normalised draft.
     */
    function ensureDocument(draft) {
      const normalized = normalizeDocument(draft);
      draft.version = normalized.version;
      draft.styling = normalized.styling;
      draft.workspaceStyling = normalized.workspaceStyling;
      draft.rules = normalized.rules;
      draft.presets = normalized.presets;
      draft.themePack = normalized.themePack;
      draft.options = normalized.options;
      return draft;
    }

    /** The shared configuration store instance. */
    const configInstance = configHandle.create();

    /**
     * The registration-facing handle that pins the shared configuration
     * instance, so the host resolves the very same state this module reads.
     */
    const configSeat = { ...configHandle, create: () => configInstance };

    /**
     * The transient interface state: which dialog is open and which settings
     * tab is active. Not persisted: a reload should not reopen a dialog with a
     * stale draft.
     */
    const uiHandle = clientStore.defineStore({
      init: () => ({ dialog: null, tab: "overview" }),
      actions: {
        /**
         * Open a dialog.
         *
         * @param {object} draft - the store draft.
         * @param {object} dialog - the dialog descriptor.
         */
        setDialog: (draft, dialog) => {
          draft.dialog = dialog;
        },
        /**
         * Close the open dialog.
         *
         * @param {object} draft - the store draft.
         */
        closeDialog: (draft) => {
          draft.dialog = null;
        },
        /**
         * Select a settings tab.
         *
         * @param {object} draft - the store draft.
         * @param {string} tab - the tab id.
         */
        setTab: (draft, tab) => {
          draft.tab = tab;
        }
      }
    });

    /** The shared interface store instance. */
    const uiInstance = uiHandle.create();

    /** The registration-facing handle that pins the shared interface instance. */
    const uiSeat = { ...uiHandle, create: () => uiInstance };

    /**
     * The undo history.
     *
     * The history holds whole documents rather than deltas: one change can
     * touch many rows, and a delta log would have to reconstruct the
     * same information a snapshot already carries. The cost is memory, which
     * the {@link HISTORY_LIMIT} bounds.
     */
    const history = { past: [], future: [] };

    /**
     * Record the current document before a mutation.
     */
    function pushHistory() {
      history.past.push(JSON.stringify(configInstance.getSnapshot()));
      if (history.past.length > HISTORY_LIMIT) history.past.shift();
      history.future.length = 0;
    }

    /**
     * Undo the last mutation.
     *
     * @returns {boolean} true when something was undone.
     */
    function undo() {
      const previous = history.past.pop();
      if (previous === undefined) return false;
      history.future.push(JSON.stringify(configInstance.getSnapshot()));
      configInstance.actions.replaceDocument(JSON.parse(previous));
      repaintAll();
      return true;
    }

    /**
     * Redo the last undone mutation.
     *
     * @returns {boolean} true when something was redone.
     */
    function redo() {
      const next = history.future.pop();
      if (next === undefined) return false;
      history.past.push(JSON.stringify(configInstance.getSnapshot()));
      configInstance.actions.replaceDocument(JSON.parse(next));
      repaintAll();
      return true;
    }

    /**
     * Whether an undo is available.
     *
     * @returns {boolean} true when the history holds a step.
     */
    function canUndo() {
      return history.past.length > 0;
    }

    /**
     * Whether a redo is available.
     *
     * @returns {boolean} true when the history holds a future step.
     */
    function canRedo() {
      return history.future.length > 0;
    }

    //#endregion

    //#region facts

    /**
     * The host services the fact layer reads.
     *
     * The rules need a session's title, working directory, workspace and
     * state. The host owns all four, in services the plugin does not control
     * and must not re-implement: the session controller's list snapshot
     * (`sessions`), the workspace controller's list snapshot (`workspaces`),
     * and — for the "done" state — the session UI's status snapshot
     * (`uiSession`). Each is optional: a host that ships none of them still
     * runs the plugin, it just has no facts to match rules against.
     */
    const factSources = { sessions: null, workspaces: null, uiSession: null };

    /**
     * The cached fact table, rebuilt whenever a host snapshot changes.
     */
    let factCache = { key: null, sessions: new Map(), workspaces: new Map() };

    /**
     * Point the fact layer at a host service.
     *
     * @param {string} name - 'sessions', 'workspaces' or 'uiSession'.
     * @param {object|null} service - the service instance.
     */
    function setFactSource(name, service) {
      factSources[name] = service || null;
      factCache = { key: null, sessions: new Map(), workspaces: new Map() };
    }

    /**
     * The state a session is in, as the rules see it.
     *
     * `running` wins over `subagent`: a subagent that is still running is
     * running. `done` needs the host's completion flag, which only the
     * session UI service publishes.
     *
     * @param {object} summary - the host's session summary.
     * @param {object} status - the host's status entry, when known.
     * @returns {string} 'running' | 'subagent' | 'done' | 'idle'.
     */
    function stateOfSummary(summary, status) {
      if (summary && summary.running === true) return "running";
      if (summary && summary.origin === "subagent") return "subagent";
      if (status && status.completionUnread === true) return "done";
      return "idle";
    }

    /**
     * Rebuild the fact table from the host snapshots.
     *
     * @returns {object} the cached tables.
     */
    function rebuildFacts() {
      const sessionsService = factSources.sessions;
      const workspacesService = factSources.workspaces;
      const uiSessionService = factSources.uiSession;
      if (!sessionsService && !workspacesService) return factCache;
      const sessionSnapshot = sessionsService && sessionsService.list
        ? sessionsService.list.getSnapshot()
        : null;
      const workspaceSnapshot = workspacesService && workspacesService.list
        ? workspacesService.list.getSnapshot()
        : null;
      const statusSnapshot =
        uiSessionService && uiSessionService.sessionStatus
          ? uiSessionService.sessionStatus.getSnapshot()
          : null;
      const key = [
        sessionSnapshot && sessionSnapshot.phase,
        sessionSnapshot && sessionSnapshot.ids ? sessionSnapshot.ids.length : -1,
        workspaceSnapshot && workspaceSnapshot.items ? workspaceSnapshot.items.length : -1,
        statusSnapshot ? statusSnapshot.size : -1
      ].join("|");
      if (key === factCache.key) return factCache;
      const sessions = new Map();
      const workspaces = new Map();
      if (sessionSnapshot && sessionSnapshot.byId) {
        for (const [id, summary] of Object.entries(sessionSnapshot.byId)) {
          const status = statusSnapshot && typeof statusSnapshot.get === "function"
            ? statusSnapshot.get(id)
            : null;
          sessions.set(id, {
            title: summary.displayTitle || summary.title || id,
            cwd: summary.cwd || "",
            workspacePath: "",
            workspaceId: "",
            state: stateOfSummary(summary, status)
          });
        }
      }
      if (workspaceSnapshot && Array.isArray(workspaceSnapshot.items)) {
        for (const workspace of workspaceSnapshot.items) {
          const workspaceId = String(workspace.workspaceId || "");
          if (!workspaceId) continue;
          workspaces.set(workspaceId, {
            path: workspace.path || "",
            title: workspace.title || workspaceId
          });
          const members = Array.isArray(workspace.sessionIds) ? workspace.sessionIds : [];
          for (const sessionId of members) {
            const facts = sessions.get(sessionId);
            if (!facts) continue;
            facts.workspacePath = workspace.path || "";
            facts.workspaceId = workspaceId;
          }
        }
      }
      factCache = { key, sessions, workspaces };
      return factCache;
    }

    /**
     * The facts of one session.
     *
     * @param {string} sessionId - the session id.
     * @returns {object|null} the facts, or null when nothing is known.
     */
    function factsOfSession(sessionId) {
      const facts = rebuildFacts().sessions.get(sessionId);
      return facts || null;
    }

    /**
     * The facts of one workspace.
     *
     * @param {string} workspaceId - the workspace id.
     * @returns {object|null} the facts, or null when nothing is known.
     */
    function factsOfWorkspace(workspaceId) {
      const facts = rebuildFacts().workspaces.get(String(workspaceId || ""));
      return facts || null;
    }

    //#endregion

    //#region painting

    /**
     * Both row-handle selector shapes in one query, so a full repaint, an
     * unload cleanup and the observer each walk the document once.
     */
    const ROW_SELECTOR_ALL =
      "[" + ROW_KEY_ATTR + '^="' + ROW_KEY_PREFIX + '"],[' + ROW_KEY_ATTR + '^="' + WORKSPACE_ROW_KEY_PREFIX + '"]';

    /**
     * The inline properties this plugin owns on a title cell.
     *
     * Every property it writes is listed here, so removing the plugin's
     * styling removes exactly what it added and nothing the host wrote.
     */
    const MANAGED_STYLE_PROPERTIES = [
      "color",
      "font-weight",
      "font-style",
      "font-family",
      "letter-spacing",
      "opacity",
      "text-decoration",
      "text-shadow",
      "background-color",
      "border-radius",
      "padding",
      "margin"
    ];

    /**
     * Whether any row currently carries a custom style. While this is false the
     * observer does no work at all, which is the common case.
     */
    let paintNeeded = false;

    /**
     * Escape a value for use inside an attribute selector.
     *
     * @param {string} value - the raw value.
     * @returns {string} the escaped value.
     */
    function escapeForSelector(value) {
      const text = String(value);
      if (typeof CSS !== "undefined" && typeof CSS.escape === "function") return CSS.escape(text);
      return text.replace(/["\\]/g, "\\$&");
    }

    /**
     * The host's session row for one session.
     *
     * @param {string} sessionId - the session id.
     * @returns {Element|null} the row, or null.
     */
    function rowElementOf(sessionId) {
      if (typeof document === "undefined") return null;
      try {
        return document.querySelector(
          "[" + ROW_KEY_ATTR + '="session:' + escapeForSelector(String(sessionId)) + '"]'
        );
      } catch {
        return null;
      }
    }

    /**
     * The host's workspace row for one workspace.
     *
     * @param {string} workspaceId - the workspace id.
     * @returns {Element|null} the row, or null.
     */
    function workspaceRowElementOf(workspaceId) {
      if (typeof document === "undefined") return null;
      try {
        return document.querySelector(
          "[" + ROW_KEY_ATTR + '="workspace:' + escapeForSelector(String(workspaceId)) + '"]'
        );
      } catch {
        return null;
      }
    }

    /**
     * The title cell of a session row.
     *
     * The host's session row is a stable child sequence: status cell, title,
     * time cell, action strip. The title is the second child.
     *
     * @param {Element|null|undefined} row - the row.
     * @returns {Element|null} the title cell, or null.
     */
    function titleElementOf(row) {
      if (!row || !row.children || row.children.length < 2) return null;
      const title = row.children[1];
      if (!title || title.tagName !== "SPAN") return null;
      return title;
    }

    /**
     * The title cell of a workspace row.
     *
     * The host's workspace row is folder glyph, chevron, `projectText` > title,
     * action strip — so the label sits one level deeper than a session row's
     * title.
     *
     * @param {Element|null|undefined} row - the row.
     * @returns {Element|null} the title cell, or null.
     */
    function workspaceTitleElementOf(row) {
      if (!row || !row.children || row.children.length < 3) return null;
      const holder = row.children[2];
      if (!holder || !holder.children || holder.children.length < 1) return null;
      const title = holder.children[0];
      if (!title || title.tagName !== "SPAN") return null;
      return title;
    }

    /**
     * The folder glyph cell of a workspace row.
     *
     * @param {Element|null|undefined} row - the row.
     * @returns {Element|null} the glyph cell, or null.
     */
    function workspaceFolderElementOf(row) {
      if (!row || !row.children || row.children.length < 1) return null;
      const glyph = row.children[0];
      if (!glyph || glyph.tagName !== "SPAN") return null;
      return glyph;
    }

    /**
     * Remove this plugin's inline style from one title cell.
     *
     * @param {Element|null|undefined} title - the title cell.
     */
    function clearRowStyle(title) {
      if (!title || !title.style || typeof title.style.removeProperty !== "function") return;
      for (const property of MANAGED_STYLE_PROPERTIES) title.style.removeProperty(property);
    }

    /**
     * Write one style onto one title cell.
     *
     * @param {Element|null|undefined} title - the title cell.
     * @param {StyleEntry|null|undefined} entry - the style; null clears.
     * @returns {boolean} true when a style was written.
     */
    function writeTitleStyle(title, entry) {
      if (!title || !title.style || typeof title.style.setProperty !== "function") return false;
      clearRowStyle(title);
      const style = toRowStyle(entry);
      if (!style) return false;
      for (const [property, value] of Object.entries(style)) {
        title.style.setProperty(kebab(property), String(value));
      }
      return true;
    }

    /**
     * Convert a camelCase style property into its CSS spelling.
     *
     * @param {string} property - the property name.
     * @returns {string} the CSS property name.
     */
    function kebab(property) {
      return property.replace(/[A-Z]/g, (letter) => "-" + letter.toLowerCase());
    }

    /**
     * The style a session row shows: its own style, else the winning rule's.
     *
     * @param {string} sessionId - the session id.
     * @returns {StyleEntry|null} the effective style.
     */
    function styleForSession(sessionId) {
      const config = configInstance.getSnapshot();
      const own = (config.styling || {})[sessionId] || null;
      if (own) return own;
      const facts = factsOfSession(sessionId);
      if (!facts) return null;
      const rule = matchRule(config.rules || [], facts);
      return rule && rule.style ? rule.style : null;
    }

    /**
     * The style a workspace row shows: its own style, else the winning rule's.
     *
     * @param {string} workspaceId - the workspace id.
     * @param {string} [workspacePath] - the workspace's path, for rule matching.
     * @param {string} [title] - the workspace's label, for rule matching.
     * @returns {StyleEntry|null} the effective style.
     */
    function styleForWorkspace(workspaceId, workspacePath, title) {
      const config = configInstance.getSnapshot();
      const own = (config.workspaceStyling || {})[workspaceId] || null;
      if (own) return own;
      // The caller may know the path already; the fact table knows it otherwise,
      // so a rule on the workspace path still applies to a row painted by its
      // handle alone.
      const facts = factsOfWorkspace(workspaceId);
      const path = workspacePath || (facts ? facts.path : "");
      if (path === "") return null;
      const rule = matchRule(config.rules || [], {
        title: title || (facts ? facts.title : ""),
        cwd: path,
        workspacePath: path,
        state: "any"
      });
      return rule && rule.style ? rule.style : null;
    }

    /**
     * Paint one session row.
     *
     * @param {Element} row - the host row.
     * @param {StyleEntry|null|undefined} entry - the style; null clears.
     * @returns {boolean} true when a title was found and updated.
     */
    function paintRow(row, entry) {
      return writeTitleStyle(titleElementOf(row), entry);
    }

    /**
     * Paint one workspace row.
     *
     * @param {Element} row - the host row.
     * @param {StyleEntry|null|undefined} entry - the style; null clears.
     * @returns {boolean} true when a title was found and updated.
     */
    function paintWorkspaceRow(row, entry) {
      const painted = writeTitleStyle(workspaceTitleElementOf(row), entry);
      const glyph = workspaceFolderElementOf(row);
      const style = normalizeStyle(entry);
      if (glyph && glyph.style && typeof glyph.style.setProperty === "function") {
        if (style && style.icon && style.color) {
          glyph.style.setProperty("color", resolveColor(style.color, style.auto, currentScheme()));
        } else {
          glyph.style.removeProperty("color");
        }
      }
      return painted;
    }

    /**
     * The row kind a `data-row-key` handle names, or null for any other row.
     *
     * @param {string} key - the `data-row-key` value.
     * @returns {string|null} 'workspace', 'session', or null.
     */
    function rowKindOfKey(key) {
      if (typeof key !== "string") return null;
      if (key.startsWith(WORKSPACE_ROW_KEY_PREFIX)) {
        return key.length > WORKSPACE_ROW_KEY_PREFIX.length ? "workspace" : null;
      }
      if (key.startsWith(ROW_KEY_PREFIX)) {
        return key.length > ROW_KEY_PREFIX.length ? "session" : null;
      }
      return null;
    }

    /**
     * Resolve one `data-row-key` handle to what should be painted on it.
     *
     * @param {string} key - the `data-row-key` value.
     * @returns {{kind: string, id: string, entry: StyleEntry|null}|null} the target, or null.
     */
    function targetOfRowKey(key) {
      const kind = rowKindOfKey(key);
      if (!kind) return null;
      if (kind === "workspace") {
        const id = key.slice(WORKSPACE_ROW_KEY_PREFIX.length);
        return { kind, id, entry: styleForWorkspace(id) };
      }
      const id = key.slice(ROW_KEY_PREFIX.length);
      return { kind, id, entry: styleForSession(id) };
    }

    /**
     * Paint one host row according to its own handle.
     *
     * @param {Element} row - the host row.
     * @returns {boolean} true when the row carried a handle and was painted.
     */
    function paintRowByKey(row) {
      if (!row || typeof row.getAttribute !== "function") return false;
      const target = targetOfRowKey(String(row.getAttribute(ROW_KEY_ATTR) || ""));
      if (!target) return false;
      return target.kind === "workspace" ? paintWorkspaceRow(row, target.entry) : paintRow(row, target.entry);
    }

    /**
     * Write one session's stored style onto its row, if the row is on screen.
     *
     * @param {string} sessionId - the session id.
     * @returns {boolean} true when at least one row was found and painted.
     */
    function paintSession(sessionId) {
      if (typeof document === "undefined") return false;
      let rows;
      try {
        rows = document.querySelectorAll(
          "[" + ROW_KEY_ATTR + '="session:' + escapeForSelector(String(sessionId)) + '"]'
        );
      } catch {
        rows = [];
      }
      if (rows.length === 0) return false;
      const entry = styleForSession(sessionId);
      for (const row of rows) paintRow(row, entry);
      return true;
    }

    /**
     * Write one workspace's stored style onto its row, if the row is on screen.
     *
     * @param {string} workspaceId - the workspace id.
     * @returns {boolean} true when the row was found and painted.
     */
    function paintWorkspace(workspaceId) {
      if (typeof document === "undefined") return false;
      let rows;
      try {
        rows = document.querySelectorAll(
          "[" + ROW_KEY_ATTR + '="workspace:' + escapeForSelector(String(workspaceId)) + '"]'
        );
      } catch {
        rows = [];
      }
      if (rows.length === 0) return false;
      const entry = styleForWorkspace(workspaceId);
      for (const row of rows) paintWorkspaceRow(row, entry);
      return true;
    }

    /**
     * Repaint every styled row currently in the document.
     */
    function paintAllRows() {
      if (typeof document === "undefined") return;
      let rows;
      try {
        rows = document.querySelectorAll(ROW_SELECTOR_ALL);
      } catch {
        return;
      }
      for (const row of rows) paintRowByKey(row);
    }

    /**
     * Repaint every row after a configuration change.
     *
     * @returns {number} the number of rows visited.
     */
    function repaintAll() {
      refreshPaintNeeded();
      if (!paintNeeded) {
        clearAllRows();
        return 0;
      }
      paintAllRows();
      return 1;
    }

    /**
     * Remove this plugin's inline style from every row.
     */
    function clearAllRows() {
      if (typeof document === "undefined") return;
      let rows;
      try {
        rows = document.querySelectorAll(ROW_SELECTOR_ALL);
      } catch {
        return;
      }
      for (const row of rows) {
        const kind = rowKindOfKey(String(row.getAttribute(ROW_KEY_ATTR) || ""));
        if (kind === "workspace") {
          clearRowStyle(workspaceTitleElementOf(row));
          const glyph = workspaceFolderElementOf(row);
          if (glyph && glyph.style) glyph.style.removeProperty("color");
        } else if (kind === "session") {
          clearRowStyle(titleElementOf(row));
        }
      }
    }

    /**
     * Repaint a single row when the DOM around it changed.
     *
     * @param {Node|null|undefined} node - the added node.
     * @returns {boolean} true when the node belonged to a host row.
     */
    function paintNodeIfRow(node) {
      if (!node || node.nodeType !== 1) return false;
      const element = node;
      const row =
        typeof element.matches === "function" && element.matches(ROW_SELECTOR_ALL)
          ? element
          : typeof element.closest === "function"
            ? element.closest(ROW_SELECTOR_ALL)
            : null;
      if (!row) return false;
      paintRowByKey(row);
      return true;
    }

    /**
     * Watch the document for host rows appearing or being replaced.
     *
     * @returns {Function} a disposer that stops observing.
     */
    function startObserver() {
      if (typeof document === "undefined" || typeof MutationObserver === "undefined") return () => {};
      const observer = new MutationObserver((records) => {
        if (!paintNeeded) return;
        for (const record of records) {
          for (const node of record.addedNodes) {
            if (paintNodeIfRow(node)) continue;
            if (!node || node.nodeType !== 1 || typeof node.querySelectorAll !== "function") continue;
            let rows;
            try {
              rows = node.querySelectorAll(ROW_SELECTOR_ALL);
            } catch {
              continue;
            }
            for (const row of rows) paintRowByKey(row);
          }
        }
      });
      const root = document.body || document.documentElement;
      if (!root) return () => {};
      try {
        observer.observe(root, { childList: true, subtree: true });
      } catch {
        return () => {};
      }
      return () => observer.disconnect();
    }

    /**
     * Recompute whether the observer has any work to do.
     *
     * @returns {boolean} true while at least one row carries a style.
     */
    function refreshPaintNeeded() {
      const config = configInstance.getSnapshot();
      paintNeeded =
        Object.keys(config.styling || {}).length > 0 ||
        Object.keys(config.workspaceStyling || {}).length > 0 ||
        (config.rules || []).length > 0;
      return paintNeeded;
    }

    /**
     * Store a session's style and apply it to the row right away.
     *
     * @param {string} sessionId - the session id.
     * @param {StyleEntry|null} entry - the entry; null removes the style.
     */
    function applyStyle(sessionId, entry) {
      pushHistory();
      configInstance.actions.setStyle(sessionId, entry);
      refreshPaintNeeded();
      paintSession(sessionId);
    }

    /**
     * Store a workspace's style and apply it to the row right away.
     *
     * @param {string} workspaceId - the workspace id.
     * @param {StyleEntry|null} entry - the entry; null removes the style.
     */
    function applyWorkspaceStyle(workspaceId, entry) {
      pushHistory();
      configInstance.actions.setWorkspaceStyle(workspaceId, entry);
      refreshPaintNeeded();
      paintWorkspace(workspaceId);
    }

    //#endregion

    //#region styles

    /** Stylesheet for the plugin's controls, decorations and settings page. */
    const CSS = `
.dsh-beautify-field { display: flex; flex-direction: column; gap: 8px; margin-bottom: 14px; }
.dsh-beautify-label { font-size: 12px; color: var(--dsw-alias-label-secondary); }
.dsh-beautify-swatches { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.dsh-beautify-swatch { width: 20px; height: 20px; padding: 0; border-radius: 5px; border: 1px solid var(--dsw-alias-border-l2); cursor: pointer; }
.dsh-beautify-swatch:hover { border-color: var(--dsw-alias-border-l3); }
.dsh-beautify-swatch[data-active="true"] { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.dsh-beautify-swatch-none { background: repeating-linear-gradient(45deg, transparent, transparent 3px, var(--dsw-alias-border-l2) 3px, var(--dsw-alias-border-l2) 4px); }
.dsh-beautify-picker { width: 24px; height: 24px; padding: 0; border: 1px solid var(--dsw-alias-border-l2); border-radius: 5px; background: transparent; cursor: pointer; }
.dsh-beautify-rgb { display: flex; gap: 10px; }
.dsh-beautify-rgb label { display: flex; align-items: center; gap: 4px; font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.dsh-beautify-rgb input { width: 58px; padding: 4px 6px; border-radius: var(--dsw-radius-sm); border: 1px solid var(--dsw-alias-border-l3); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font-size: 12px; }
.dsh-beautify-slider { display: flex; align-items: center; gap: 10px; }
.dsh-beautify-slider input[type="range"] { flex: 1; }
.dsh-beautify-value { min-width: 36px; text-align: right; font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.dsh-beautify-seg { display: inline-flex; gap: 2px; padding: 2px; border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-2); }
.dsh-beautify-seg button { padding: 4px 10px; border: 0; border-radius: var(--dsw-radius-sm); background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; font-size: 12px; }
.dsh-beautify-seg button[data-active="true"] { background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); }
.dsh-beautify-preview { padding: 10px 12px; border-radius: var(--dsw-radius-md); border: 1px solid var(--dsw-alias-border-l3); background: var(--dsw-alias-bg-layer-1); font-size: 14px; line-height: 20px; }
.dsh-beautify-actions { display: flex; gap: 8px; justify-content: flex-end; }
.dsh-beautify-actions .dsh-beautify-left { margin-right: auto; }
.dsh-beautify-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dsh-beautify-text { padding: 4px 8px; border-radius: var(--dsw-radius-sm); border: 1px solid var(--dsw-alias-border-l3); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font-size: 12px; }
.dsh-beautify-check { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.dsh-beautify-presets { display: flex; gap: 6px; flex-wrap: wrap; }
.dsh-beautify-preset { padding: 4px 10px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l3); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); cursor: pointer; font-size: 12px; }
.dsh-beautify-preset:hover { color: var(--dsw-alias-label-primary); border-color: var(--dsw-alias-brand-primary); }
.dsh-beautify-badge { font-size: 12px; line-height: 1; margin-left: 4px; }
.dsh-beautify-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; }
.dsh-beautify-quick { border: 0; background: transparent; cursor: pointer; padding: 2px; color: var(--dsw-alias-label-tertiary); font-size: 12px; }
.dsh-beautify-quick:hover { color: var(--dsw-alias-label-primary); }
.dsh-beautify-summary { font-size: 11px; color: var(--dsw-alias-label-tertiary); padding: 2px 8px; }
.dsh-beautify-tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--dsw-alias-border-l2); margin-bottom: 14px; }
.dsh-beautify-tab { padding: 6px 12px; border: 0; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; font-size: 13px; border-bottom: 2px solid transparent; }
.dsh-beautify-tab[data-active="true"] { color: var(--dsw-alias-label-primary); border-bottom-color: var(--dsw-alias-brand-primary); }
.dsh-beautify-card { border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md); padding: 10px 12px; margin-bottom: 10px; background: var(--dsw-alias-bg-layer-1); }
.dsh-beautify-card h4 { margin: 0 0 6px; font-size: 13px; color: var(--dsw-alias-label-primary); }
.dsh-beautify-card p { margin: 0 0 8px; font-size: 12px; color: var(--dsw-alias-label-tertiary); }
.dsh-beautify-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 8px; }
.dsh-beautify-stat { display: flex; justify-content: space-between; font-size: 12px; padding: 3px 0; color: var(--dsw-alias-label-secondary); }
.dsh-beautify-empty { font-size: 12px; color: var(--dsw-alias-label-tertiary); padding: 8px 0; }
`;

    /**
     * Install {@link CSS} once per document.
     *
     * The tag is attributed with `data-plugin` so DSH's module system can retire
     * it when the plugin unloads, and keyed with `data-plugin-css` so a
     * re-materialization cannot double-inject it.
     */
    function injectStyles() {
      if (typeof document === "undefined") return;
      const tagId = "dsh-session-beautify/styles.css";
      if (document.querySelector('style[data-plugin-css="' + tagId + '"]') !== null) return;
      const tag = document.createElement("style");
      tag.dataset.plugin = "dsh-session-beautify";
      tag.dataset.pluginCss = tagId;
      tag.textContent = CSS;
      document.head.appendChild(tag);
    }

    //#endregion

    //#region locale

    /** Chinese copy; the key set is shared with {@link en}. */
    const zh = {
      "menu.appearance": "自定义外观",
      "dialog.title": "自定义外观",
      "dialog.desc": "为这个会话的标题设置颜色、发光、粗细、阴影等。设置只保存在本机浏览器里。",
      "dialog.desc.workspace": "为这个工作区的名称设置颜色、发光、粗细、阴影等。设置只保存在本机浏览器里。",
      "dialog.presets": "预设",
      "dialog.preview": "预览",
      "field.color": "颜色",
      "field.auto": "自适应明暗",
      "field.glow": "文字发光",
      "field.weight": "字体粗细",
      "field.shadow": "字体阴影",
      "field.style": "字体样式",
      "field.spacing": "字间距",
      "field.background": "底色",
      "field.opacity": "透明度",
      "field.badge": "徽标",
      "field.icon": "工作区图标着色",
      "weight.regular": "常规",
      "weight.medium": "中",
      "weight.semibold": "半粗",
      "weight.bold": "粗",
      "shadow.on": "开",
      "shadow.off": "关",
      "none": "不显示",
      "on": "开",
      "off": "关",
      "action.reset": "清除自定义",
      "action.done": "完成",
      "action.close": "关闭",
      "action.save": "保存为预设",
      "action.presetName": "预设名称",
      "action.delete": "删除",
      "action.add": "添加",
      "action.export": "导出",
      "action.import": "导入",
      "action.copy": "复制到剪贴板",
      "action.undo": "撤销",
      "action.redo": "重做",
      "preview.sample": "这是一条会话标题",
      "preview.sample.workspace": "这是一个工作区名称",
      "preset.builtin": "内置",
      "preset.user": "自定义",
      "rule.title": "规则",
      "rule.name": "名称",
      "rule.match": "标题匹配",
      "rule.matchMode": "匹配方式",
      "rule.path": "工作目录包含",
      "rule.workspacePath": "工作区路径包含",
      "rule.state": "状态",
      "rule.order": "优先级",
      "rule.enabled": "启用",
      "rule.style": "外观",
      "rule.add": "新增规则",
      "rule.empty": "还没有规则。新增一条规则，会自动给匹配的会话上色。",
      "rule.regexInvalid": "正则表达式无效",
      "state.any": "任意",
      "state.running": "运行中",
      "state.idle": "空闲",
      "state.done": "已完成",
      "state.subagent": "子代理",
      "matchMode.contains": "包含",
      "matchMode.regex": "正则",
      "settings.nav": "会话外观",
      "settings.tab.overview": "概览",
      "settings.tab.presets": "预设",
      "settings.tab.rules": "规则",
      "settings.tab.theme": "主题包",
      "settings.tab.data": "数据",
      "settings.overview": "已定制的会话：{sessions}；已定制的工作区：{workspaces}；规则：{rules}；预设：{presets}。",
      "settings.theme.none": "不启用主题包",
      "settings.theme.apply": "启用这个主题包",
      "settings.theme.current": "当前启用",
      "settings.data.export": "导出全部配置（JSON）",
      "settings.data.import": "粘贴 JSON 以导入",
      "settings.data.imported": "导入完成。",
      "settings.data.invalid": "这段 JSON 不是合法的配置。",
      "settings.options": "行装饰",
      "options.badgeInRow": "在标题后显示徽标",
      "options.dotInRow": "在标题前显示颜色圆点",
      "options.quickAction": "在行尾显示快捷按钮",
      "options.hoverSummary": "在悬停卡片里显示摘要",
      "options.autoScheme": "颜色自动适配明暗主题",
      "decoration.badge": "徽标",
      "decoration.quick": "自定义外观"
    };

    /** English copy; the key set is shared with {@link zh}. */
    const en = {
      "menu.appearance": "Customize appearance",
      "dialog.title": "Customize appearance",
      "dialog.desc": "Set the colour, glow, weight and shadow of this session's title. The setting is stored in this browser only.",
      "dialog.desc.workspace": "Set the colour, glow, weight and shadow of this workspace's name. The setting is stored in this browser only.",
      "dialog.presets": "Presets",
      "dialog.preview": "Preview",
      "field.color": "Colour",
      "field.auto": "Adapt to light/dark",
      "field.glow": "Text glow",
      "field.weight": "Font weight",
      "field.shadow": "Text shadow",
      "field.style": "Font style",
      "field.spacing": "Letter spacing",
      "field.background": "Pill background",
      "field.opacity": "Opacity",
      "field.badge": "Badge",
      "field.icon": "Tint the workspace glyph",
      "weight.regular": "Regular",
      "weight.medium": "Medium",
      "weight.semibold": "Semi-bold",
      "weight.bold": "Bold",
      "shadow.on": "On",
      "shadow.off": "Off",
      "none": "None",
      "on": "On",
      "off": "Off",
      "action.reset": "Clear",
      "action.done": "Done",
      "action.close": "Close",
      "action.save": "Save as preset",
      "action.presetName": "Preset name",
      "action.delete": "Delete",
      "action.add": "Add",
      "action.export": "Export",
      "action.import": "Import",
      "action.copy": "Copy to clipboard",
      "action.undo": "Undo",
      "action.redo": "Redo",
      "preview.sample": "This is a session title",
      "preview.sample.workspace": "This is a workspace name",
      "preset.builtin": "Built-in",
      "preset.user": "Custom",
      "rule.title": "Rules",
      "rule.name": "Name",
      "rule.match": "Title match",
      "rule.matchMode": "Match mode",
      "rule.path": "Working directory contains",
      "rule.workspacePath": "Workspace path contains",
      "rule.state": "State",
      "rule.order": "Priority",
      "rule.enabled": "Enabled",
      "rule.style": "Appearance",
      "rule.add": "Add a rule",
      "rule.empty": "No rules yet. Add one and matching sessions are coloured automatically.",
      "rule.regexInvalid": "Invalid regular expression",
      "state.any": "Any",
      "state.running": "Running",
      "state.idle": "Idle",
      "state.done": "Done",
      "state.subagent": "Subagent",
      "matchMode.contains": "Contains",
      "matchMode.regex": "Regular expression",
      "settings.nav": "Session appearance",
      "settings.tab.overview": "Overview",
      "settings.tab.presets": "Presets",
      "settings.tab.rules": "Rules",
      "settings.tab.theme": "Theme pack",
      "settings.tab.data": "Data",
      "settings.overview": "Styled sessions: {sessions}; styled workspaces: {workspaces}; rules: {rules}; presets: {presets}.",
      "settings.theme.none": "No theme pack",
      "settings.theme.apply": "Enable this theme pack",
      "settings.theme.current": "Currently enabled",
      "settings.data.export": "Export the whole configuration (JSON)",
      "settings.data.import": "Paste JSON to import",
      "settings.data.imported": "Import complete.",
      "settings.data.invalid": "That JSON is not a valid configuration.",
      "settings.options": "Row decorations",
      "options.badgeInRow": "Show a badge after the title",
      "options.dotInRow": "Show a colour dot before the title",
      "options.quickAction": "Show a quick button at the end of the row",
      "options.hoverSummary": "Show a summary line in the hover card",
      "options.autoScheme": "Adapt colours to the light/dark theme",
      "decoration.badge": "Badge",
      "decoration.quick": "Customize appearance"
    };

    /** The active translator; rebound whenever the locale seat is (re)bound. */
    let activeT = (key, params) => {
      const entry = zh[key];
      if (typeof entry !== "string") return key;
      return Object.keys(params || {}).reduce((text, name) => text.replace("{" + name + "}", String(params[name])), entry);
    };

    /**
     * Register the dictionaries and bind the translator.
     *
     * @param {object} scope - the injected scope.
     */
    function installDictionaries(scope) {
      scope.effect(() => scope.locale.register(NS, { zh, en }), "session-beautify: dictionaries");
      activeT = scope.locale.bind(NS);
    }

    //#endregion

    //#region components: the style editor

    /**
     * The style editor: every appearance field, in one reusable block.
     *
     * The dialog and the rules panel both edit the same shape,
     * so they both edit it through this component. The editor is uncontrolled
     * towards its parent: it reports the whole entry on every change.
     *
     * @param {object} props - `{ entry, onChange, t, showIcon }`.
     * @returns {any} the editor.
     */
    function StyleEditor(props) {
      const { entry, onChange, t } = props;
      const value = entry || {};
      const channels = colorToRgb(value.color);
      const setChannel = (index, raw) => {
        const base = channels || [0, 0, 0];
        const next = base.slice();
        next[index] = Math.max(0, Math.min(255, parseInt(raw, 10) || 0));
        onChange({ ...value, color: rgbToHex(next[0], next[1], next[2]) });
      };
      const toggle = (key) => onChange({ ...value, [key]: !value[key] });
      const seg = (key, options, labels) =>
        h(
          "div",
          { className: "dsh-beautify-seg" },
          options.map((option) =>
            h(
              "button",
              {
                key: String(option),
                type: "button",
                "data-active": value[key] === option ? "true" : "false",
                onClick: () => onChange({ ...value, [key]: option })
              },
              labels(option)
            )
          )
        );

      return h(
        "div",
        null,
        h(
          "div",
          { className: "dsh-beautify-field" },
          h("span", { className: "dsh-beautify-label" }, t("field.color")),
          h(
            "div",
            { className: "dsh-beautify-swatches" },
            SWATCHES.map((swatch) =>
              h("button", {
                key: swatch || "none",
                type: "button",
                className: swatch === "" ? "dsh-beautify-swatch dsh-beautify-swatch-none" : "dsh-beautify-swatch",
                "data-active": value.color === swatch ? "true" : "false",
                "aria-label": swatch === "" ? t("none") : swatch,
                title: swatch === "" ? t("none") : swatch,
                style: swatch === "" ? undefined : { background: swatch },
                onClick: () => onChange({ ...value, color: swatch })
              })
            ),
            h("input", {
              type: "color",
              className: "dsh-beautify-picker",
              value: value.color || "#5b8def",
              "aria-label": t("field.color"),
              onChange: (event) => onChange({ ...value, color: event.target.value })
            })
          ),
          h(
            "div",
            { className: "dsh-beautify-rgb" },
            ["R", "G", "B"].map((label, index) =>
              h(
                "label",
                { key: label },
                label,
                h("input", {
                  type: "number",
                  min: 0,
                  max: 255,
                  value: channels ? channels[index] : "",
                  placeholder: "—",
                  onChange: (event) => setChannel(index, event.target.value)
                })
              )
            )
          ),
          h(
            "label",
            { className: "dsh-beautify-check" },
            h("input", {
              type: "checkbox",
              checked: value.auto === true,
              onChange: () => toggle("auto")
            }),
            t("field.auto")
          )
        ),
        h(
          "div",
          { className: "dsh-beautify-field" },
          h("span", { className: "dsh-beautify-label" }, t("field.glow")),
          h(
            "div",
            { className: "dsh-beautify-slider" },
            h("input", {
              type: "range",
              min: 0,
              max: GLOW_MAX,
              step: 1,
              value: Number(value.glow) || 0,
              "aria-label": t("field.glow"),
              onChange: (event) => onChange({ ...value, glow: Number(event.target.value) })
            }),
            h(
              "span",
              { className: "dsh-beautify-value" },
              (Number(value.glow) || 0) === 0 ? t("none") : Number(value.glow) + "px"
            )
          )
        ),
        h(
          "div",
          { className: "dsh-beautify-field" },
          h("span", { className: "dsh-beautify-label" }, t("field.weight")),
          seg(
            "weight",
            WEIGHTS,
            (value) =>
              value === 400
                ? t("weight.regular")
                : value === 500
                  ? t("weight.medium")
                  : value === 600
                    ? t("weight.semibold")
                    : t("weight.bold")
          )
        ),
        h(
          "div",
          { className: "dsh-beautify-field" },
          h("span", { className: "dsh-beautify-label" }, t("field.shadow")),
          h(
            "div",
            { className: "dsh-beautify-seg" },
            h(
              "button",
              { type: "button", "data-active": value.shadow ? "false" : "true", onClick: () => onChange({ ...value, shadow: false }) },
              t("shadow.off")
            ),
            h(
              "button",
              { type: "button", "data-active": value.shadow ? "true" : "false", onClick: () => onChange({ ...value, shadow: true }) },
              t("shadow.on")
            )
          )
        ),
        h(
          "div",
          { className: "dsh-beautify-field" },
          h("span", { className: "dsh-beautify-label" }, t("field.style")),
          h(
            "div",
            { className: "dsh-beautify-row" },
            [
              ["italic", t("field.style") + " · italic"],
              ["underline", t("field.style") + " · underline"],
              ["strike", t("field.style") + " · strike"],
              ["mono", t("field.style") + " · mono"]
            ].map(([key, label]) =>
              h(
                "label",
                { key, className: "dsh-beautify-check" },
                h("input", {
                  type: "checkbox",
                  checked: value[key] === true,
                  onChange: () => toggle(key)
                }),
                label
              )
            )
          )
        ),
        h(
          "div",
          { className: "dsh-beautify-field" },
          h("span", { className: "dsh-beautify-label" }, t("field.spacing")),
          seg("spacing", SPACINGS, (value) => (value === 0 ? t("none") : value + "px"))
        ),
        h(
          "div",
          { className: "dsh-beautify-field" },
          h("span", { className: "dsh-beautify-label" }, t("field.opacity")),
          seg("opacity", OPACITIES, (value) => String(value))
        ),
        h(
          "div",
          { className: "dsh-beautify-field" },
          h("span", { className: "dsh-beautify-label" }, t("field.background")),
          h(
            "div",
            { className: "dsh-beautify-swatches" },
            h("button", {
              type: "button",
              className: "dsh-beautify-swatch dsh-beautify-swatch-none",
              "data-active": !value.background ? "true" : "false",
              "aria-label": t("none"),
              onClick: () => onChange({ ...value, background: "" })
            }),
            h("input", {
              type: "color",
              className: "dsh-beautify-picker",
              value: value.background || "#5b8def",
              "aria-label": t("field.background"),
              onChange: (event) => onChange({ ...value, background: event.target.value })
            })
          )
        ),
        h(
          "div",
          { className: "dsh-beautify-field" },
          h("span", { className: "dsh-beautify-label" }, t("field.badge")),
          h("input", {
            type: "text",
            className: "dsh-beautify-text",
            value: value.badge || "",
            placeholder: "🔥",
            "aria-label": t("field.badge"),
            onChange: (event) => onChange({ ...value, badge: event.target.value })
          })
        ),
        props.showIcon
          ? h(
              "label",
              { className: "dsh-beautify-check" },
              h("input", {
                type: "checkbox",
                checked: value.icon === true,
                onChange: () => toggle("icon")
              }),
              t("field.icon")
            )
          : null
      );
    }

    //#endregion

    //#region components: dialogs

    /**
     * The appearance dialog: one row's style, with presets and a live preview.
     *
     * @param {object} props - `{ dialog, config, t }`.
     * @returns {any} the dialog.
     */
    function AppearanceDialog(props) {
      const { dialog, config, t } = props;
      const kind = dialog.kind === "workspace" ? "workspace" : "session";
      const targetId = dialog.targetId || dialog.sessionId || "";
      const initial = dialog.initial ?? null;
      const [draft, setDraft] = useState(initial);
      const presets = allPresets(config);

      const preview = toRowStyle(draft);

      const commit = (entry) => {
        pushHistory();
        if (kind === "workspace") {
          configInstance.actions.setWorkspaceStyle(targetId, entry);
          refreshPaintNeeded();
          paintWorkspace(targetId);
        } else {
          configInstance.actions.setStyle(targetId, entry);
          refreshPaintNeeded();
          paintSession(targetId);
        }
        uiInstance.actions.closeDialog();
      };

      const saveAsPreset = () => {
        const name = typeof window !== "undefined" && typeof window.prompt === "function"
          ? window.prompt(t("action.presetName"), "")
          : "";
        if (!name) return;
        pushHistory();
        configInstance.actions.setPresets([
          ...(config.presets || []),
          { id: "user-" + Date.now().toString(36), name, style: draft }
        ]);
        uiInstance.actions.closeDialog();
      };

      const footer = h(
        "div",
        { className: "dsh-beautify-actions" },
        h(
          "div",
          { className: "dsh-beautify-left" },
          h(Button, { variant: "outline", onClick: saveAsPreset }, t("action.save"))
        ),
        h(Button, { variant: "outline", onClick: () => commit(null) }, t("action.reset")),
        h(Button, { variant: "primary", onClick: () => commit(draft) }, t("action.done"))
      );

      return h(
        Modal,
        {
          open: true,
          onClose: () => uiInstance.actions.closeDialog(),
          closeLabel: t("action.close"),
          title: t("dialog.title"),
          description: kind === "workspace" ? t("dialog.desc.workspace") : t("dialog.desc"),
          footer
        },
        h(
          "div",
          { className: "dsh-beautify-field" },
          h("span", { className: "dsh-beautify-label" }, t("dialog.presets")),
          h(
            "div",
            { className: "dsh-beautify-presets" },
            presets.map((preset) =>
              h(
                "button",
                {
                  key: preset.id,
                  type: "button",
                  className: "dsh-beautify-preset",
                  onClick: () => setDraft(preset.style)
                },
                preset.name
              )
            )
          )
        ),
        h(StyleEditor, { entry: draft, onChange: setDraft, t, showIcon: kind === "workspace" }),
        h(
          "div",
          { className: "dsh-beautify-field" },
          h("span", { className: "dsh-beautify-label" }, t("dialog.preview")),
          h(
            "div",
            {
              className: "dsh-beautify-preview",
              style: {
                color: preview && preview.color ? preview.color : undefined,
                fontWeight: preview && preview.fontWeight ? preview.fontWeight : undefined,
                fontStyle: preview && preview.fontStyle ? preview.fontStyle : undefined,
                textDecoration: preview && preview.textDecoration ? preview.textDecoration : undefined,
                textShadow: preview && preview.textShadow ? preview.textShadow : undefined,
                backgroundColor: preview && preview.backgroundColor ? preview.backgroundColor : undefined,
                opacity: preview && preview.opacity ? preview.opacity : undefined
              }
            },
            t(kind === "workspace" ? "preview.sample.workspace" : "preview.sample")
          )
        )
      );
    }

    /**
     * The overlay seat: the appearance dialog, nothing else.
     *
     * @param {object} props - slot props including the store hooks.
     * @returns {any} the dialog, or null.
     */
    function BeautifyOverlays(props) {
      const { useStore } = props;
      const t = typeof props.t === "function" ? props.t : activeT;
      const dialog = useStore((state) => state.dialog);
      const config = configInstance.getSnapshot();
      if (!dialog) return null;
      const key = (dialog.kind === "workspace" ? "workspace:" : "session:") +
        (dialog.targetId || dialog.sessionId || "");
      return h(AppearanceDialog, { key, dialog, config, t });
    }

    //#endregion

    //#region presets and theme helpers

    /**
     * Every preset the user can pick: the built-in ones plus their own.
     *
     * The built-in presets come first, so the common case is one click away
     * and a user's own presets never push them out of reach.
     *
     * @param {object} config - the persisted document.
     * @returns {StylePreset[]} the presets.
     */
    function allPresets(config) {
      const own = config && Array.isArray(config.presets) ? config.presets : [];
      return [...BUILTIN_PRESETS, ...own];
    }

    /** The theme runtime, once the host has provided it. */
    let themeRuntime = null;

    /**
     * Apply the configured theme pack to the host's theme service.
     *
     * The pack is a token layer, not a theme of its own: it stacks over
     * whatever theme the user has chosen, and removing it restores the host's
     * own palette exactly. The layer is replaced (not stacked twice) whenever
     * the pack changes.
     */
    function applyThemePack() {
      if (!themeRuntime || typeof themeRuntime.overrideTokens !== "function") return;
      const pack = configInstance.getSnapshot().themePack;
      if (themeLayer) {
        themeLayer();
        themeLayer = null;
      }
      if (!pack || !pack.tokens) return;
      try {
        themeLayer = themeRuntime.overrideTokens(THEME_LAYER_SOURCE, pack.tokens);
      } catch (error) {
        console.warn("[dsh-session-beautify] the theme pack could not be applied", error);
      }
    }

    /** The disposer of the theme layer this plugin currently owns. */
    let themeLayer = null;

    /**
     * The layer identity the theme service knows this plugin's layer by.
     *
     * One layer per source, so a second call replaces the first instead of
     * stacking a duplicate.
     */
    const THEME_LAYER_SOURCE = "dsh-session-beautify";

    //#endregion

    //#region components: row decorations

    /**
     * The badge shown after a session row's timestamp.
     *
     * @param {object} props - `{ sessionId, useStore, t }`.
     * @returns {any} the badge, or null.
     */
    function SessionBadge(props) {
      const { sessionId, useStore, t } = props;
      const entry = useStore((state) => (state.styling || {})[sessionId] || null);
      const enabled = useStore((state) => (state.options || {}).badgeInRow !== false);
      if (!enabled || !entry || !entry.badge) return null;
      return h("span", { className: "dsh-beautify-badge", title: t("decoration.badge") }, entry.badge);
    }

    /**
     * The colour dot shown before a session row's title.
     *
     * @param {object} props - `{ sessionId, useStore, t }`.
     * @returns {any} the dot, or null.
     */
    function SessionDot(props) {
      const { sessionId, useStore } = props;
      const entry = useStore((state) => (state.styling || {})[sessionId] || null);
      const enabled = useStore((state) => (state.options || {}).dotInRow === true);
      if (!enabled || !entry || !entry.color) return null;
      return h("span", {
        className: "dsh-beautify-dot",
        style: { background: resolveColor(entry.color, entry.auto, currentScheme()) }
      });
    }

    /**
     * The quick-appearance button in a session row's hover strip.
     *
     * @param {object} props - `{ sessionId, displayTitle, t }`.
     * @returns {any} the button, or null.
     */
    function SessionQuickAction(props) {
      const { sessionId, displayTitle, t, useStore } = props;
      const enabled = useStore((state) => (state.options || {}).quickAction !== false);
      if (!enabled) return null;
      return h(
        "button",
        {
          type: "button",
          className: "dsh-beautify-quick",
          title: t("decoration.quick"),
          "aria-label": t("decoration.quick"),
          onClick: () => openSessionAppearance(sessionId, displayTitle)
        },
        "🎨"
      );
    }

    /**
     * The summary line in a session row's hover card.
     *
     * @param {object} props - `{ sessionId, useStore, t }`.
     * @returns {any} the summary, or null.
     */
    function SessionHoverSummary(props) {
      const { sessionId, useStore } = props;
      const entry = useStore((state) => (state.styling || {})[sessionId] || null);
      const enabled = useStore((state) => (state.options || {}).hoverSummary === true);
      if (!enabled || !entry) return null;
      const parts = [];
      if (entry.color) parts.push(entry.color);
      if (entry.weight) parts.push(String(entry.weight));
      if (entry.badge) parts.push(entry.badge);
      if (parts.length === 0) return null;
      return h("div", { className: "dsh-beautify-summary" }, parts.join(" · "));
    }

    //#endregion

    //#region components: the settings page

    /**
     * The rules tab: the rule list, edited in place.
     *
     * @param {object} props - `{ config, t }`.
     * @returns {any} the tab.
     */
    function RulesTab(props) {
      const { config, t } = props;
      const rules = config.rules || [];
      const write = (next) => {
        pushHistory();
        configInstance.actions.setRules(next);
        refreshPaintNeeded();
        paintAllRows();
      };
      const patch = (id, changes) =>
        write(rules.map((rule) => (rule.id === id ? { ...rule, ...changes } : rule)));
      const remove = (id) => write(rules.filter((rule) => rule.id !== id));
      const add = () =>
        write([
          ...rules,
          {
            id: "rule-" + Date.now().toString(36),
            name: "",
            enabled: true,
            match: "",
            matchMode: "contains",
            path: "",
            workspacePath: "",
            state: "any",
            order: 100,
            style: { color: "#5b8def", auto: true }
          }
        ]);

      if (rules.length === 0) {
        return h(
          "div",
          null,
          h("div", { className: "dsh-beautify-empty" }, t("rule.empty")),
          h(Button, { variant: "primary", onClick: add }, t("rule.add"))
        );
      }

      return h(
        "div",
        null,
        rules.map((rule) =>
          h(
            "div",
            { key: rule.id, className: "dsh-beautify-card" },
            h(
              "div",
              { className: "dsh-beautify-row" },
              h("input", {
                type: "text",
                className: "dsh-beautify-text",
                value: rule.name || "",
                placeholder: t("rule.name"),
                "aria-label": t("rule.name"),
                onChange: (event) => patch(rule.id, { name: event.target.value })
              }),
              h(
                "label",
                { className: "dsh-beautify-check" },
                h("input", {
                  type: "checkbox",
                  checked: rule.enabled !== false,
                  onChange: (event) => patch(rule.id, { enabled: event.target.checked })
                }),
                t("rule.enabled")
              ),
              h(Button, { variant: "outline", onClick: () => remove(rule.id) }, t("action.delete"))
            ),
            h(
              "div",
              { className: "dsh-beautify-row", style: { marginTop: "8px" } },
              h("input", {
                type: "text",
                className: "dsh-beautify-text",
                value: rule.match || "",
                placeholder: t("rule.match"),
                "aria-label": t("rule.match"),
                onChange: (event) => patch(rule.id, { match: event.target.value })
              }),
              h(
                "select",
                {
                  className: "dsh-beautify-text",
                  value: rule.matchMode || "contains",
                  "aria-label": t("rule.matchMode"),
                  onChange: (event) => patch(rule.id, { matchMode: event.target.value })
                },
                RULE_MATCH_MODES.map((mode) =>
                  h(
                    "option",
                    { key: mode, value: mode, selected: (rule.matchMode || "contains") === mode },
                    t(mode === "regex" ? "matchMode.regex" : "matchMode.contains")
                  )
                )
              ),
              h(
                "select",
                {
                  className: "dsh-beautify-text",
                  value: rule.state || "any",
                  "aria-label": t("rule.state"),
                  onChange: (event) => patch(rule.id, { state: event.target.value })
                },
                RULE_STATES.map((state) =>
                  h(
                    "option",
                    { key: state, value: state, selected: (rule.state || "any") === state },
                    t(state === "any" ? "state.any" : "state." + state)
                  )
                )
              )
            ),
            h(
              "div",
              { className: "dsh-beautify-row", style: { marginTop: "8px" } },
              h("input", {
                type: "text",
                className: "dsh-beautify-text",
                value: rule.path || "",
                placeholder: t("rule.path"),
                "aria-label": t("rule.path"),
                onChange: (event) => patch(rule.id, { path: event.target.value })
              }),
              h("input", {
                type: "text",
                className: "dsh-beautify-text",
                value: rule.workspacePath || "",
                placeholder: t("rule.workspacePath"),
                "aria-label": t("rule.workspacePath"),
                onChange: (event) => patch(rule.id, { workspacePath: event.target.value })
              }),
              h("input", {
                type: "number",
                className: "dsh-beautify-text",
                value: rule.order === undefined ? 100 : rule.order,
                "aria-label": t("rule.order"),
                onChange: (event) => patch(rule.id, { order: Number(event.target.value) || 0 })
              })
            ),
            rule.matchMode === "regex" && rule.match !== "" && !isValidRegex(rule.match)
              ? h("div", { className: "dsh-beautify-empty" }, t("rule.regexInvalid"))
              : null,
            h(
              "div",
              { className: "dsh-beautify-presets", style: { marginTop: "8px" } },
              allPresets(config).map((preset) =>
                h(
                  "button",
                  {
                    key: preset.id,
                    type: "button",
                    className: "dsh-beautify-preset",
                    "data-active": sameStyle(rule.style, preset.style) ? "true" : "false",
                    onClick: () => patch(rule.id, { style: preset.style })
                  },
                  preset.name
                )
              )
            )
          )
        ),
        h(Button, { variant: "primary", onClick: add }, t("rule.add"))
      );
    }

    /**
     * Whether two style entries describe the same look.
     *
     * @param {StyleEntry|null|undefined} a - the first entry.
     * @param {StyleEntry|null|undefined} b - the second entry.
     * @returns {boolean} true when they match.
     */
    function sameStyle(a, b) {
      const left = normalizeStyle(a);
      const right = normalizeStyle(b);
      if (!left || !right) return left === right;
      return JSON.stringify(left) === JSON.stringify(right);
    }

    /**
     * The presets tab: the user's own presets, deletable.
     *
     * @param {object} props - `{ config, t }`.
     * @returns {any} the tab.
     */
    function PresetsTab(props) {
      const { config, t } = props;
      const own = config.presets || [];
      const remove = (id) => {
        pushHistory();
        configInstance.actions.setPresets(own.filter((preset) => preset.id !== id));
      };
      return h(
        "div",
        null,
        h(
          "div",
          { className: "dsh-beautify-grid" },
          allPresets(config).map((preset) =>
            h(
              "div",
              { key: preset.id, className: "dsh-beautify-card" },
              h("h4", null, preset.name),
              h(
                "p",
                null,
                preset.builtin ? t("preset.builtin") : t("preset.user"),
                preset.style && preset.style.color ? " · " + preset.style.color : ""
              ),
              preset.builtin
                ? null
                : h(Button, { variant: "outline", onClick: () => remove(preset.id) }, t("action.delete"))
            )
          )
        )
      );
    }

    /**
     * The theme-pack tab: the packs the plugin ships, plus the active one.
     *
     * @param {object} props - `{ config, t }`.
     * @returns {any} the tab.
     */
    function ThemeTab(props) {
      const { config, t } = props;
      const active = config.themePack;
      const choose = (pack) => {
        pushHistory();
        configInstance.actions.setThemePack(pack);
        applyThemePack();
      };
      return h(
        "div",
        null,
        h(
          "div",
          { className: "dsh-beautify-grid" },
          BUILTIN_THEME_PACKS.map((pack) =>
            h(
              "div",
              { key: pack.id, className: "dsh-beautify-card" },
              h("h4", null, pack.name),
              h("p", null, Object.keys(pack.tokens).length + " tokens"),
              h(
                "div",
                { className: "dsh-beautify-row" },
                h(
                  "button",
                  {
                    type: "button",
                    className: "dsh-beautify-preset",
                    "data-active": active && active.id === pack.id ? "true" : "false",
                    onClick: () => choose(pack)
                  },
                  active && active.id === pack.id ? t("settings.theme.current") : t("settings.theme.apply")
                )
              )
            )
          )
        ),
        h(
          "div",
          { className: "dsh-beautify-row", style: { marginTop: "10px" } },
          h(
            "button",
            {
              type: "button",
              className: "dsh-beautify-preset",
              "data-active": active ? "false" : "true",
              onClick: () => choose(null)
            },
            t("settings.theme.none")
          )
        )
      );
    }

    /**
     * The data tab: export and import the whole configuration.
     *
     * @param {object} props - `{ config, t }`.
     * @returns {any} the tab.
     */
    function DataTab(props) {
      const { config, t } = props;
      const [text, setText] = useState("");
      const [note, setNote] = useState("");
      const serialized = JSON.stringify(config, null, 2);
      const copy = () => {
        if (typeof navigator !== "undefined" && navigator.clipboard) {
          void navigator.clipboard.writeText(serialized);
        }
        setNote(t("action.copy"));
      };
      const importText = () => {
        let parsed;
        try {
          parsed = JSON.parse(text);
        } catch {
          setNote(t("settings.data.invalid"));
          return;
        }
        pushHistory();
        configInstance.actions.replaceDocument(parsed);
        refreshPaintNeeded();
        paintAllRows();
        applyThemePack();
        setNote(t("settings.data.imported"));
      };
      return h(
        "div",
        null,
        h(
          "div",
          { className: "dsh-beautify-row" },
          h(Button, { variant: "outline", onClick: copy }, t("action.copy")),
          h(Button, { variant: "outline", onClick: () => setText(serialized) }, t("action.export"))
        ),
        h(
          "div",
          { className: "dsh-beautify-field", style: { marginTop: "12px" } },
          h("span", { className: "dsh-beautify-label" }, t("settings.data.import")),
          h("textarea", {
            className: "dsh-beautify-text",
            style: { width: "100%", minHeight: "120px" },
            value: text,
            "aria-label": t("settings.data.import"),
            onChange: (event) => setText(event.target.value)
          }),
          h(Button, { variant: "primary", onClick: importText }, t("action.import"))
        ),
        note ? h("div", { className: "dsh-beautify-empty" }, note) : null
      );
    }

    /**
     * The overview tab: the statistics and the row-decoration switches.
     *
     * @param {object} props - `{ config, t }`.
     * @returns {any} the tab.
     */
    function OverviewTab(props) {
      const { config, t } = props;
      const options = config.options || {};
      const stats = [
        ["sessions", Object.keys(config.styling || {}).length],
        ["workspaces", Object.keys(config.workspaceStyling || {}).length],
        ["rules", (config.rules || []).length],
        ["presets", (config.presets || []).length]
      ];
      const toggle = (key) => {
        pushHistory();
        configInstance.actions.setOption(key, !options[key]);
        refreshPaintNeeded();
        paintAllRows();
      };
      return h(
        "div",
        null,
        h(
          "div",
          { className: "dsh-beautify-card" },
          stats.map(([label, value]) =>
            h("div", { key: label, className: "dsh-beautify-stat" }, h("span", null, label), h("span", null, String(value)))
          )
        ),
        h(
          "div",
          { className: "dsh-beautify-card" },
          h("h4", null, t("settings.options")),
          [
            ["badgeInRow", "options.badgeInRow"],
            ["dotInRow", "options.dotInRow"],
            ["quickAction", "options.quickAction"],
            ["hoverSummary", "options.hoverSummary"]
          ].map(([key, label]) =>
            h(
              "label",
              { key, className: "dsh-beautify-check" },
              h("input", {
                type: "checkbox",
                checked: options[key] === true,
                onChange: () => toggle(key)
              }),
              t(label)
            )
          )
        )
      );
    }

    /**
     * The plugin's settings page.
     *
     * The page is one section in the host's settings panel: it carries the
     * presets, the rules, the theme pack, the data tab and the undo/redo
     * controls. The tab state is transient, so a reload lands on the overview.
     *
     * @param {object} props - `{ useStore, t, close }`.
     * @returns {any} the page.
     */
    function BeautifySettingsSection(props) {
      const { useStore, t } = props;
      const config = useStore((state) => state);
      const [tab, setTab] = useState("overview");
      const tabs = [
        ["overview", "settings.tab.overview"],
        ["presets", "settings.tab.presets"],
        ["rules", "settings.tab.rules"],
        ["theme", "settings.tab.theme"],
        ["data", "settings.tab.data"]
      ];
      const body =
        tab === "presets"
          ? h(PresetsTab, { config, t })
          : tab === "rules"
            ? h(RulesTab, { config, t })
            : tab === "theme"
              ? h(ThemeTab, { config, t })
              : tab === "data"
                ? h(DataTab, { config, t })
                : h(OverviewTab, { config, t });
      return h(
        "div",
        null,
        h(
          "div",
          { className: "dsh-beautify-tabs" },
          tabs.map(([id, label]) =>
            h(
              "button",
              {
                key: id,
                type: "button",
                className: "dsh-beautify-tab",
                "data-active": tab === id ? "true" : "false",
                onClick: () => setTab(id)
              },
              t(label)
            )
          )
        ),
        h(
          "div",
          { className: "dsh-beautify-row", style: { marginBottom: "12px" } },
          h(
            "button",
            {
              type: "button",
              className: "dsh-beautify-preset",
              disabled: !canUndo(),
              onClick: () => undo()
            },
            t("action.undo")
          ),
          h(
            "button",
            {
              type: "button",
              className: "dsh-beautify-preset",
              disabled: !canRedo(),
              onClick: () => redo()
            },
            t("action.redo")
          )
        ),
        body
      );
    }

    //#endregion

    //#region components: menu entries and settings surface

    /**
     * A glyph for the menu rows, if the primitives module offers one.
     *
     * The icon families the host ships are not interchangeable (`Regular` and
     * `16` suffixes name different sets), so the candidate list is probed at
     * runtime rather than hard-coded. A missing icon is not an error: the menu
     * row simply has no glyph.
     *
     * @returns {any|null} the icon element, or null.
     */
    function appearanceIcon() {
      const candidates = [
        "IconPersonalizationOutlineRegular",
        "IconBrushOutlineRegular",
        "IconPaletteOutlineRegular",
        "IconColorOutlineRegular"
      ];
      for (const name of candidates) {
        const component = primitives[name];
        if (typeof component === "function") return h(component, { size: 14 });
      }
      return null;
    }

    /**
     * The keyed glyph the shared context menu renders for the workspace entry.
     *
     * The menu's data contribution names an icon key; the popup asks the
     * `contextMenu.icon` slot for that key and mounts this component inside its
     * leading cell.
     *
     * @returns {any} the glyph, or null when the primitives ship none.
     */
    function WorkspaceAppearanceIcon() {
      return appearanceIcon();
    }

    /**
     * Open the appearance dialog for one session.
     *
     * @param {string} sessionId - the session id.
     * @param {string} displayTitle - the label to show in the dialog.
     */
    function openSessionAppearance(sessionId, displayTitle) {
      const styling = configInstance.getSnapshot().styling || {};
      uiInstance.actions.setDialog({
        kind: "session",
        targetId: sessionId,
        displayTitle: displayTitle || sessionId,
        initial: styling[sessionId] || null
      });
    }

    /**
     * Open the appearance dialog for one workspace.
     *
     * @param {string} workspaceId - the workspace id.
     * @param {string} displayTitle - the label to show in the dialog.
     */
    function openWorkspaceAppearance(workspaceId, displayTitle) {
      const styling = configInstance.getSnapshot().workspaceStyling || {};
      uiInstance.actions.setDialog({
        kind: "workspace",
        targetId: workspaceId,
        displayTitle: displayTitle || workspaceId,
        initial: styling[workspaceId] || null
      });
    }

    /**
     * The session row's menu entry: 自定义外观.
     *
     * @param {object} props - `{ sessionId, displayTitle, useMenuOpenState, t }`.
     * @returns {any} the menu row.
     */
    function AppearanceMenuItem(props) {
      const { sessionId, displayTitle, useMenuOpenState } = props;
      const t = typeof props.t === "function" ? props.t : activeT;
      const [, setMenuOpen] = useMenuOpenState();
      return h(MenuItemButton, {
        icon: appearanceIcon(),
        onSelect: () => {
          // Close the menu first: the dialog is mounted in `shell.overlay`, and
          // the menu row itself unmounts with the menu.
          setMenuOpen(false);
          openSessionAppearance(sessionId, displayTitle);
        },
        children: t("menu.appearance")
      });
    }

    /**
     * The settings page's nav glyph.
     *
     * @returns {any} the glyph, or null when the primitives ship none.
     */
    function SettingsIcon() {
      return appearanceIcon();
    }

    //#endregion

    //#region plugin

    /**
     * Register the workspace menu entries through the shared context-menu
     * capability.
     *
     * The contribution goes in BEFORE the glyph seat: if registering the keyed
     * icon ever fails on a host that ships no such slot, the menu entries must
     * still exist. A missing glyph is cosmetic; a missing menu entry is not.
     *
     * @param {object} scope - the scope that holds `slots` and `locale`.
     * @param {object} menuScope - the scope that additionally holds `contextMenus`.
     */
    function registerWorkspaceMenu(scope, menuScope) {
      menuScope.effect(
        () =>
          menuScope.contextMenus.register({
            id: WORKSPACE_MENU_ID,
            target: "workspace",
            // After 在应用中打开 (200) and before 删除 (300): the destructive
            // row stays last. The registry sorts by order, then by id.
            order: 250,
            resolve: (target) => {
              const workspaceId = String((target && target.workspaceId) || "");
              if (!workspaceId) return [];
              const displayTitle = String(target.displayTitle || workspaceId);
              return [
                {
                  id: "appearance",
                  label: activeT("menu.appearance"),
                  icon: { key: WORKSPACE_ICON_KEY },
                  run: () => {
                    openWorkspaceAppearance(workspaceId, displayTitle);
                  }
                }
              ];
            }
          }),
        "session-beautify: workspace menu"
      );

      try {
        scope.slots.inject("contextMenu.icon", function* () {
          yield scope.slots.register(
            // EXACTLY the shape the shipped plugins use: name + key, nothing
            // else. The glyph seat is keyed and carries no locale of its own.
            { name: "contextMenu.icon", key: WORKSPACE_ICON_KEY },
            WorkspaceAppearanceIcon
          );
        });
      } catch (error) {
        console.warn("[dsh-session-beautify] the workspace menu glyph could not be registered", error);
      }
    }

    /**
     * Register the row decorations.
     *
     * Each seat is a separate registration, so a host that ships only some of
     * them keeps the ones it has. The decorations read the plugin's own store,
     * which is passed as the registration's store seat, so they re-render when
     * the configuration changes.
     *
     * @param {object} scope - the scope that holds `slots`.
     */
    function registerRowDecorations(scope) {
      scope.slots.inject("sidebar.session.row.trailing", function* () {
        yield scope.slots.register(
          {
            name: "sidebar.session.row.trailing",
            id: "session-beautify.badge",
            order: 100,
            locale: NS,
            store: configSeat
          },
          SessionBadge
        );
      });

      scope.slots.inject("sidebar.session.row.leading", function* () {
        yield scope.slots.register(
          {
            name: "sidebar.session.row.leading",
            id: "session-beautify.dot",
            order: 100,
            locale: NS,
            store: configSeat
          },
          SessionDot
        );
      });

      scope.slots.inject("sidebar.session.row.hover", function* () {
        yield scope.slots.register(
          {
            name: "sidebar.session.row.hover",
            id: "session-beautify.summary",
            order: 100,
            locale: NS,
            store: configSeat
          },
          SessionHoverSummary
        );
      });

      scope.slots.inject("sidebar.workspaces.session.row.action", function* () {
        yield scope.slots.register(
          {
            name: "sidebar.workspaces.session.row.action",
            id: "session-beautify.quick",
            order: 300,
            locale: NS,
            store: configSeat
          },
          SessionQuickAction
        );
      });
    }

    /**
     * Register the settings page and its nav glyph.
     *
     * @param {object} scope - the scope that holds `slots` and `locale`.
     */
    function registerSettingsSection(scope) {
      scope.slots.inject("settings.section", function* () {
        yield scope.slots.register(
          {
            name: "settings.section",
            id: "session-beautify",
            order: 78,
            label: () => scope.locale.bind(NS)("settings.nav"),
            locale: NS,
            store: configSeat
          },
          BeautifySettingsSection
        );
      });

      scope.slots.inject("settings.section.icon", function* () {
        yield scope.slots.register(
          {
            name: "settings.section.icon",
            id: "session-beautify"
          },
          SettingsIcon
        );
      });
    }

    /**
     * Point the fact layer at the host's services and repaint when they change.
     *
     * Every service is optional: a host that ships none of them still runs the
     * plugin, it just has no facts to match rules against.
     *
     * @param {object} scope - the injected scope.
     */
    function registerFactSources(scope) {
      scope.inject(["sessions"], (sessionScope) => {
        setFactSource("sessions", sessionScope.sessions);
        const list = sessionScope.sessions && sessionScope.sessions.list;
        if (list && typeof list.subscribe === "function") {
          scope.effect(() => list.subscribe(() => repaintAll()), "session-beautify: session facts");
        }
      });

      scope.inject(["workspaces"], (workspaceScope) => {
        setFactSource("workspaces", workspaceScope.workspaces);
        const list = workspaceScope.workspaces && workspaceScope.workspaces.list;
        if (list && typeof list.subscribe === "function") {
          scope.effect(() => list.subscribe(() => repaintAll()), "session-beautify: workspace facts");
        }
      });

      scope.inject(["uiSession", "uiSession.sessionStatus"], (uiScope) => {
        const status = uiScope.get?.("uiSession.sessionStatus") ?? uiScope.uiSession?.sessionStatus;
        setFactSource("uiSession", { sessionStatus: status });
        if (status && typeof status.subscribe === "function") {
          uiScope.effect(() => status.subscribe(() => repaintAll()), "session-beautify: session status");
        }
      });
    }

    /**
     * Take the host's theme service and keep the active scheme fresh.
     *
     * @param {object} scope - the injected scope.
     */
    function registerTheme(scope) {
      scope.inject(["theme"], (themeScope) => {
        themeRuntime = themeScope.theme || null;
        const snapshot = themeRuntime && typeof themeRuntime.getTheme === "function" ? themeRuntime.getTheme() : null;
        if (snapshot && snapshot.active && snapshot.active.colorScheme) {
          activeScheme = snapshot.active.colorScheme;
        }
        applyThemePack();
        // The host marks its dark palette with `body[data-ds-dark-theme]`.
        // Watching that attribute is how this plugin learns that the scheme
        // flipped: an "auto" colour has to be re-resolved against the new
        // background, and the host's own theme change event is emitted on the
        // root context, which a sibling plugin never hears.
        scope.effect(() => {
          if (typeof document === "undefined" || typeof MutationObserver === "undefined") return () => {};
          const body = document.body;
          if (!body) return () => {};
          const observer = new MutationObserver(() => {
            const next = currentScheme();
            if (next === activeScheme) return;
            activeScheme = next;
            repaintAll();
          });
          try {
            observer.observe(body, { attributes: true, attributeFilter: ["data-ds-dark-theme"] });
          } catch {
            return () => {};
          }
          return () => observer.disconnect();
        }, "session-beautify: scheme changes");
      });
    }

    /**
     * Register the menu entries, the overlay, the decorations, the settings
     * page and the row painter.
     *
     * @param {object} ctx - the host context handed to the client half.
     */
    function apply(ctx) {
      if (!ctx || typeof ctx.inject !== "function") return;
      injectStyles();

      ctx.inject(["slots", "locale"], (scope) => {
        installDictionaries(scope);

        scope.slots.inject("sidebar.workspaces.session.menu.item", function* () {
          yield scope.slots.register(
            {
              name: "sidebar.workspaces.session.menu.item",
              id: "session-beautify.appearance",
              order: 450,
              locale: NS
            },
            AppearanceMenuItem
          );
        });

        scope.slots.inject("shell.overlay", function* () {
          yield scope.slots.register(
            {
              name: "shell.overlay",
              id: "session-beautify.overlays",
              locale: NS,
              store: uiSeat
            },
            BeautifyOverlays
          );
        });

        registerRowDecorations(scope);
        registerSettingsSection(scope);
        registerFactSources(scope);
        registerTheme(scope);

        // The workspace menu is a SECOND, independent dependency: `contextMenus`
        // is a nested inject so a deployment missing it only loses the workspace
        // entry, never the session styling above.
        scope.inject(["contextMenus"], (menuScope) => {
          registerWorkspaceMenu(scope, menuScope);
        });

        // The painter lives as long as the scope does: when the plugin is
        // disabled the rows are handed back to the host untouched.
        scope.effect(() => {
          refreshPaintNeeded();
          const stop = startObserver();
          if (paintNeeded) paintAllRows();
          return () => {
            stop();
            clearAllRows();
          };
        }, "session-beautify: row painter");
      });
    }

    /**
     * Exported `[]` on purpose: every service this module needs is acquired with
     * `ctx.inject` inside {@link apply}, so this entry always reaches the active
     * state and can never stall the shell's boot audit on a missing service.
     */
    const inject = [];

    exports.apply = apply;
    exports.inject = inject;
    exports.NS = NS;
    exports.STORE_KEY = STORE_KEY;
    exports.WORKSPACE_ICON_KEY = WORKSPACE_ICON_KEY;
    exports.WORKSPACE_MENU_ID = WORKSPACE_MENU_ID;
    // Test-only surface: the pure helpers and the store handles, so they can be
    // exercised without a DOM.
    exports.__test = {
      // pure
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
      allPresets,
      // document
      configHandle,
      configInstance,
      configSeat,
      uiHandle,
      uiInstance,
      uiSeat,
      // rules and facts
      setFactSource,
      factsOfSession,
      factsOfWorkspace,
      rebuildFacts,
      stateOfSummary,
      // painting
      escapeForSelector,
      rowElementOf,
      titleElementOf,
      clearRowStyle,
      writeTitleStyle,
      paintRow,
      workspaceRowElementOf,
      workspaceTitleElementOf,
      paintWorkspaceRow,
      paintRowByKey,
      targetOfRowKey,
      rowKindOfKey,
      paintAllRows,
      clearAllRows,
      paintSession,
      paintWorkspace,
      repaintAll,
      applyStyle,
      applyWorkspaceStyle,
      refreshPaintNeeded,
      styleForSession,
      styleForWorkspace,
      // history
      pushHistory,
      undo,
      redo,
      canUndo,
      canRedo,
      // theme
      applyThemePack,
      // constants
      SWATCHES,
      GLOW_MAX,
      WEIGHTS,
      SPACINGS,
      OPACITIES,
      RULE_STATES,
      RULE_MATCH_MODES,
      BUILTIN_PRESETS,
      BUILTIN_THEME_PACKS,
      ROW_SELECTOR_ALL,
      DOC_VERSION,
      dictionaries: { zh, en },
      setTranslator: (t) => {
        activeT = t;
      }
    };
    return module.exports;
  }
});
