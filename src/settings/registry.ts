/**
 * The settings registry (docs/customization.md, section 2.1). Every setting is
 * declared once here with its type, default, group, the layers that may
 * override it, and whether a change repaginates the book. Screens, the quick
 * panel, reset, export and import are all driven from this list.
 */
import { isFontId } from "./fonts.ts";
import { isThemeId } from "./user-themes.ts";
import { normalizeHex } from "./colour.ts";

export type Layer = "session" | "book" | "profile" | "global";

export type Group = "typography" | "page" | "theme" | "light" | "layout" | "barStyle" | "gestures" | "turns" | "behaviour" | "library" | "bookmark";

type Base = {
  key: string;
  group: Group;
  /** Layers that may override the default. Everything may be set globally. */
  scopes: Layer[];
  /** True when a change re-lays out the book, so the reader keeps its place around it. */
  relayout: boolean;
  depth: "quick" | "standard" | "advanced";
};

export type NumberSetting = Base & { type: "number"; default: number; min: number; max: number; step: number };
export type ChoiceSetting = Base & { type: "choice"; default: string; choices: readonly string[] };
export type BooleanSetting = Base & { type: "boolean"; default: boolean };
/** An ordered list of elements for a layout slot, each from the slot's catalog, no repeats. */
export type ElementsSetting = Base & { type: "elements"; default: readonly string[]; catalog: readonly string[]; max: number };
/** A reading font: a built-in choice or an imported font's id (see fonts.ts). */
export type FontSetting = Base & { type: "font"; default: string };

/**
 * A theme: a built-in id or a user theme's id (see user-themes.ts). With
 * `follow`, the value "follow" is allowed too (the app theme follows the reading theme).
 */
export type ThemeSetting = Base & { type: "theme"; default: string; follow?: boolean };

/** An opaque colour, stored as lower-case #rrggbb (C6b). */
export type ColourSetting = Base & { type: "colour"; default: string };

export type Setting = NumberSetting | ChoiceSetting | BooleanSetting | FontSetting | ThemeSetting | ElementsSetting | ColourSetting;
export type Value = number | string | boolean | readonly string[];

const ALL: Layer[] = ["session", "book", "profile", "global"];
const NOT_SESSION: Layer[] = ["book", "profile", "global"];
const PROFILE_UP: Layer[] = ["profile", "global"];

export const ALIGNMENTS = ["publisher", "start", "justify"] as const;
export const THEME_IDS = ["light", "paper", "gray", "dark", "black", "night", "contrast"] as const;
/** The app theme: "follow" uses the reading theme resolved from profile and global (roadmap 2.3). */
export const APP_THEMES = ["follow", ...THEME_IDS] as const;
/**
 * The book's own colours (C4): auto keeps them on light themes and replaces them
 * on dark ones; keep never replaces them, except a colour too faint on the page;
 * replace always uses the theme's.
 */
export const BOOK_COLORS = ["auto", "keep", "replace"] as const;
export const TURN_STYLES = ["none", "slide", "fade", "curl", "burn"] as const;
/**
 * What the header and footer bands can show while reading (docs/customization.md, 3.3).
 * Time left comes from this session's reading speed until Milestone 7 keeps it across sessions.
 */
export const AMBIENT = ["title", "author", "chapter", "page", "pagesLeft", "timeLeftChapter", "timeLeftBook", "percent", "clock", "battery", "bookmarkRibbon"] as const;
export const AMBIENT_SLOTS = [
  "layout.header.left",
  "layout.header.center",
  "layout.header.right",
  "layout.footer.left",
  "layout.footer.center",
  "layout.footer.right",
] as const;
const NONE: readonly string[] = [];
/**
 * Controls for the bars that appear on a tap in the middle of the page (3.3).
 * Bookmarks, search, annotations and profile switching join as they are built.
 */
export const CONTROLS = ["back", "title", "contents", "look", "flow", "prevChapter", "slider", "nextChapter", "percent", "bookmarkSet", "bookmarkGo"] as const;
/** The reading bookmark's controls (C7): drawn only while the bookmark is on. */
export const BOOKMARK_CONTROLS = ["bookmarkSet", "bookmarkGo"] as const;
/** Everything the reading bookmark adds to the bars and bands (C7, C7b): offered and drawn only while it is on. */
export const BOOKMARK_ELEMENTS = [...BOOKMARK_CONTROLS, "bookmarkRibbon"] as const;
/**
 * The bars on a middle tap (C5): the top bar, and the bottom panel's upper
 * (quick) and lower rows. Each is three zones, start, centre and end, like the
 * header and footer lines.
 */
export const BARS = ["top", "quick", "bottom"] as const;
export const ZONES = ["start", "center", "end"] as const;
export const CONTROL_SLOTS = [
  "layout.top.start",
  "layout.top.center",
  "layout.top.end",
  "layout.quick.start",
  "layout.quick.center",
  "layout.quick.end",
  "layout.bottom.start",
  "layout.bottom.center",
  "layout.bottom.end",
] as const;
/** How a bar places its controls: in its three zones, or spread evenly across the whole bar. */
export const ARRANGEMENTS = ["zones", "spread"] as const;
/** Bar style (C5): how the tap bars sit and look. They float over the text, so none of these repaginate. */
export const BAR_PLACEMENTS = ["attached", "floating"] as const;
export const BAR_BACKGROUNDS = ["solid", "translucent", "none"] as const;
export const BAR_HEIGHTS = ["compact", "comfortable"] as const;
export const CONTROL_SIZES = ["small", "medium", "large"] as const;
export const CONTROL_LABELS = ["labels", "icons"] as const;
/**
 * What a gesture can do (3.5): the controls' actions, plus turning a page and
 * showing the bars. The page runs a turn itself; the rest go to the app.
 */
export const ACTIONS = [
  "none",
  "prevPage",
  "nextPage",
  "bars",
  "contents",
  "look",
  "prevChapter",
  "nextChapter",
  "flow",
  "back",
  "bookmarkSet",
  "bookmarkGo",
  "bookmarkRemove",
] as const;
/** Where a book opens (C7): where it was last read, or at its reading bookmark when it has one. */
export const BOOKMARK_OPEN_AT = ["lastRead", "bookmark"] as const;
/** A strip at the page's edge that only goes to the bookmark (C7b). It is cut out of the page's tap zones. */
export const BOOKMARK_REGIONS = ["none", "topRight", "topEdge", "rightEdge"] as const;
/** How Go is started: a tap, or a double tap so a stray touch can't jump away (C7b). */
export const BOOKMARK_ACTIVATIONS = ["tap", "doubleTap"] as const;
/**
 * The library shelf (C6). Its look follows the profile like the reading look,
 * but never one book, so profile and Everywhere only. Defaults draw the shelf
 * Quire drew before.
 */
export const SHELF_STYLES = ["minimal", "pills"] as const;
export const COVER_SIZES = ["small", "medium", "large"] as const;
export const COVER_SIDES = ["start", "end"] as const;
export const TITLE_WEIGHTS = ["regular", "medium", "bold"] as const;
/** Where an uncoloured pill gets its colour: its cover's average, the theme's pill colour, or one colour of the reader's for every pill. */
export const PILL_COLOURS = ["cover", "theme", "single"] as const;
/** The text on a pill: whichever of black and white reads better, or always light or dark. */
export const PILL_INKS = ["auto", "light", "dark"] as const;
/** The library's background: the app theme's, or a colour of the reader's (C6b). */
export const SHELF_BACKGROUNDS = ["theme", "custom"] as const;
/** The font of the titles on the shelf: the app's own, or one of the phone's families (C6b). Reading fonts live in the page, not the app. */
export const SHELF_FONTS = ["app", "serif", "sans", "mono"] as const;
const SHELF = { group: "library", scopes: PROFILE_UP, relayout: false, depth: "standard" } as const;
const BOOKMARK = { group: "bookmark", scopes: PROFILE_UP, relayout: false, depth: "standard" } as const;
const ZONE = { catalog: CONTROLS, max: 6, group: "layout", scopes: NOT_SESSION, relayout: false, depth: "standard" } as const;
const STYLE = { group: "barStyle", scopes: NOT_SESSION, relayout: false, depth: "standard" } as const;
const ARRANGE = { choices: ARRANGEMENTS, group: "layout", scopes: NOT_SESSION, relayout: false, depth: "standard" } as const;
const GESTURE = { type: "choice", choices: ACTIONS, group: "gestures", scopes: PROFILE_UP, relayout: false, depth: "standard" } as const;

export const SETTINGS = [
  { key: "type.fontSize", type: "number", default: 100, min: 60, max: 300, step: 1, group: "typography", scopes: ALL, relayout: true, depth: "quick" },
  { key: "type.fontFamily", type: "font", default: "publisher", group: "typography", scopes: NOT_SESSION, relayout: true, depth: "quick" },
  { key: "type.lineHeight", type: "number", default: 0, min: 0, max: 2.4, step: 0.05, group: "typography", scopes: NOT_SESSION, relayout: true, depth: "standard" },
  { key: "type.paragraphSpacing", type: "number", default: -1, min: -1, max: 2, step: 0.1, group: "typography", scopes: NOT_SESSION, relayout: true, depth: "standard" },
  { key: "type.alignment", type: "choice", default: "publisher", choices: ALIGNMENTS, group: "typography", scopes: NOT_SESSION, relayout: true, depth: "standard" },
  { key: "type.hyphenation", type: "boolean", default: false, group: "typography", scopes: NOT_SESSION, relayout: true, depth: "standard" },
  { key: "type.publisherStyles", type: "boolean", default: true, group: "typography", scopes: NOT_SESSION, relayout: true, depth: "standard" },
  { key: "page.marginX", type: "number", default: 4, min: 0, max: 20, step: 1, group: "page", scopes: NOT_SESSION, relayout: true, depth: "standard" },
  { key: "page.maxWidth", type: "number", default: 720, min: 400, max: 1600, step: 20, group: "page", scopes: NOT_SESSION, relayout: true, depth: "advanced" },
  { key: "theme.id", type: "theme", default: "light", group: "theme", scopes: ALL, relayout: false, depth: "quick" },
  { key: "theme.bookColors", type: "choice", default: "auto", choices: BOOK_COLORS, group: "theme", scopes: NOT_SESSION, relayout: false, depth: "standard" },
  { key: "app.theme", type: "theme", default: "follow", follow: true, group: "theme", scopes: ["global"], relayout: false, depth: "standard" },
  // The reader's own screen brightness. 0 follows the system. Only the reader's window changes,
  // so leaving the reader or the app always gives the system value back.
  { key: "light.brightness", type: "number", default: 0, min: 0, max: 1, step: 0.05, group: "light", scopes: ALL, relayout: false, depth: "quick" },
  // A black veil over the page, for going dimmer than the system minimum (spec 4E). 0 is off.
  { key: "light.dimmer", type: "number", default: 0, min: 0, max: 0.85, step: 0.05, group: "light", scopes: ALL, relayout: false, depth: "quick" },
  // An amber veil, independent of the theme. 0 is off.
  { key: "light.warmth", type: "number", default: 0, min: 0, max: 0.6, step: 0.05, group: "light", scopes: ALL, relayout: false, depth: "quick" },
  // Header and footer slots. Empty by default: the page shows only the text. A band with
  // anything in it grows the page margin to fit, so these repaginate.
  { key: "layout.header.left", type: "elements", default: NONE, catalog: AMBIENT, max: 3, group: "layout", scopes: NOT_SESSION, relayout: true, depth: "standard" },
  { key: "layout.header.center", type: "elements", default: NONE, catalog: AMBIENT, max: 3, group: "layout", scopes: NOT_SESSION, relayout: true, depth: "standard" },
  { key: "layout.header.right", type: "elements", default: NONE, catalog: AMBIENT, max: 3, group: "layout", scopes: NOT_SESSION, relayout: true, depth: "standard" },
  { key: "layout.footer.left", type: "elements", default: NONE, catalog: AMBIENT, max: 3, group: "layout", scopes: NOT_SESSION, relayout: true, depth: "standard" },
  { key: "layout.footer.center", type: "elements", default: NONE, catalog: AMBIENT, max: 3, group: "layout", scopes: NOT_SESSION, relayout: true, depth: "standard" },
  { key: "layout.footer.right", type: "elements", default: NONE, catalog: AMBIENT, max: 3, group: "layout", scopes: NOT_SESSION, relayout: true, depth: "standard" },
  // The bars on a middle tap. The defaults are the bars Quire had before they were configurable.
  // They float over the text, so changing them never repaginates.
  // Each bar is three zones (C5); the defaults put the controls where the single lists drew them.
  { key: "layout.top.start", type: "elements", default: ["back", "title"], ...ZONE },
  { key: "layout.top.center", type: "elements", default: NONE, ...ZONE },
  { key: "layout.top.end", type: "elements", default: NONE, ...ZONE },
  { key: "layout.quick.start", type: "elements", default: NONE, ...ZONE },
  { key: "layout.quick.center", type: "elements", default: ["prevChapter", "slider", "nextChapter", "percent"], ...ZONE },
  { key: "layout.quick.end", type: "elements", default: NONE, ...ZONE },
  { key: "layout.bottom.start", type: "elements", default: NONE, ...ZONE },
  { key: "layout.bottom.center", type: "elements", default: ["contents", "look", "flow"], ...ZONE },
  { key: "layout.bottom.end", type: "elements", default: NONE, ...ZONE },
  { key: "layout.top.arrange", type: "choice", default: "zones", ...ARRANGE },
  { key: "layout.quick.arrange", type: "choice", default: "zones", ...ARRANGE },
  // The lower row spread its controls across the bar before zones existed.
  { key: "layout.bottom.arrange", type: "choice", default: "spread", ...ARRANGE },
  // Bar style: the defaults are the bars as they were drawn before C5.
  { key: "bar.top.placement", type: "choice", default: "attached", choices: BAR_PLACEMENTS, ...STYLE },
  { key: "bar.bottom.placement", type: "choice", default: "attached", choices: BAR_PLACEMENTS, ...STYLE },
  { key: "bar.top.background", type: "choice", default: "solid", choices: BAR_BACKGROUNDS, ...STYLE },
  { key: "bar.bottom.background", type: "choice", default: "solid", choices: BAR_BACKGROUNDS, ...STYLE },
  { key: "bar.top.width", type: "number", default: 100, min: 50, max: 100, step: 5, ...STYLE },
  { key: "bar.bottom.width", type: "number", default: 100, min: 50, max: 100, step: 5, ...STYLE },
  { key: "bar.top.radius", type: "number", default: 0, min: 0, max: 28, step: 2, ...STYLE },
  { key: "bar.bottom.radius", type: "number", default: 0, min: 0, max: 28, step: 2, ...STYLE },
  { key: "bar.height", type: "choice", default: "comfortable", choices: BAR_HEIGHTS, ...STYLE },
  { key: "bar.controlSize", type: "choice", default: "medium", choices: CONTROL_SIZES, ...STYLE },
  { key: "bar.labels", type: "choice", default: "labels", choices: CONTROL_LABELS, ...STYLE },
  { key: "bar.gap", type: "number", default: 6, min: 0, max: 24, step: 2, ...STYLE },
  { key: "library.style", type: "choice", default: "minimal", choices: SHELF_STYLES, ...SHELF, depth: "quick" },
  { key: "library.showCovers", type: "boolean", default: false, ...SHELF },
  { key: "library.showAuthor", type: "boolean", default: true, ...SHELF },
  { key: "library.showProgress", type: "boolean", default: true, ...SHELF },
  { key: "library.pillColour", type: "choice", default: "cover", choices: PILL_COLOURS, ...SHELF },
  { key: "library.pillSingle", type: "colour", default: "#5b6c8f", ...SHELF },
  { key: "library.pillInk", type: "choice", default: "auto", choices: PILL_INKS, ...SHELF },
  { key: "library.background", type: "choice", default: "theme", choices: SHELF_BACKGROUNDS, ...SHELF },
  { key: "library.backgroundColour", type: "colour", default: "#f4f1ea", ...SHELF },
  { key: "library.titleFont", type: "choice", default: "app", choices: SHELF_FONTS, ...SHELF },
  // The reading bookmark (C7). Off by default, so the minimal bars stay minimal.
  { key: "bookmark.enabled", type: "boolean", default: false, ...BOOKMARK },
  { key: "bookmark.confirmMove", type: "boolean", default: true, ...BOOKMARK },
  { key: "bookmark.openAt", type: "choice", default: "lastRead", choices: BOOKMARK_OPEN_AT, ...BOOKMARK },
  // C7b: a dedicated Go strip, how Go starts, and what the header/footer ribbon shows.
  { key: "bookmark.goRegion", type: "choice", default: "none", choices: BOOKMARK_REGIONS, ...BOOKMARK },
  { key: "bookmark.goRegionSize", type: "number", default: 32, min: 24, max: 48, step: 4, ...BOOKMARK },
  { key: "bookmark.goActivation.region", type: "choice", default: "tap", choices: BOOKMARK_ACTIVATIONS, ...BOOKMARK },
  { key: "bookmark.goActivation.control", type: "choice", default: "tap", choices: BOOKMARK_ACTIVATIONS, ...BOOKMARK },
  { key: "bookmark.ribbonChapter", type: "boolean", default: false, ...BOOKMARK },
  { key: "library.pillPadding", type: "number", default: 14, min: 4, max: 28, step: 2, ...SHELF },
  { key: "library.pillGap", type: "number", default: 10, min: 0, max: 24, step: 2, ...SHELF },
  { key: "library.pillRadius", type: "number", default: 28, min: 0, max: 32, step: 2, ...SHELF },
  { key: "library.coverSize", type: "choice", default: "medium", choices: COVER_SIZES, ...SHELF },
  { key: "library.coverSide", type: "choice", default: "start", choices: COVER_SIDES, ...SHELF },
  { key: "library.titleSize", type: "number", default: 17, min: 13, max: 26, step: 1, ...SHELF },
  { key: "library.titleWeight", type: "choice", default: "bold", choices: TITLE_WEIGHTS, ...SHELF },
  { key: "library.titleLines", type: "number", default: 2, min: 1, max: 4, step: 1, ...SHELF },
  { key: "library.detailSize", type: "number", default: 13, min: 10, max: 20, step: 1, ...SHELF },
  // Tap zones: thirds of the page. Left and right follow the "reading direction" setting.
  { key: "gesture.tapLeft", default: "prevPage", ...GESTURE },
  { key: "gesture.tapCenter", default: "bars", ...GESTURE },
  { key: "gesture.tapRight", default: "nextPage", ...GESTURE },
  // A horizontal swipe always turns the page. Vertical swipes are free in Pages mode only;
  // in Scroll mode they scroll. Long press stays text selection.
  { key: "gesture.swipeUp", default: "none", ...GESTURE },
  { key: "gesture.swipeDown", default: "none", ...GESTURE },
  { key: "gesture.twoFingerTap", default: "none", ...GESTURE },
  { key: "turn.style", type: "choice", default: "none", choices: TURN_STYLES, group: "turns", scopes: NOT_SESSION, relayout: false, depth: "standard" },
  { key: "turn.duration", type: "number", default: 280, min: 120, max: 1200, step: 20, group: "turns", scopes: NOT_SESSION, relayout: false, depth: "standard" },
  { key: "turn.followReduceMotion", type: "boolean", default: true, group: "turns", scopes: ["global"], relayout: false, depth: "advanced" },
] as const satisfies readonly Setting[];

export type SettingKey = (typeof SETTINGS)[number]["key"];

/** The value type of each key, from its declaration. */
export type SettingValue<K extends SettingKey> =
  Extract<(typeof SETTINGS)[number], { key: K }> extends { type: "number" }
    ? number
    : Extract<(typeof SETTINGS)[number], { key: K }> extends { type: "boolean" }
      ? boolean
      : Extract<(typeof SETTINGS)[number], { key: K }> extends { type: "font" | "theme" }
        ? string
        : Extract<(typeof SETTINGS)[number], { key: K }> extends { type: "elements" }
          ? readonly string[]
          : Extract<(typeof SETTINGS)[number], { key: K }> extends { choices: readonly (infer C)[] }
        ? C
        : never;

export type Resolved = { [K in SettingKey]: SettingValue<K> };

const BY_KEY = new Map<string, Setting>(SETTINGS.map((setting) => [setting.key, setting as Setting]));

export function settingFor(key: string): Setting | null {
  return BY_KEY.get(key) ?? null;
}

/**
 * Check one value against its declaration. A number is rounded to its step and
 * clamped; anything of the wrong type, an unknown key, or an unknown choice is
 * dropped (null), never trusted.
 */
export function cleanValue(key: string, value: unknown): Value | null {
  const setting = settingFor(key);
  if (!setting) return null;
  switch (setting.type) {
    case "number": {
      if (typeof value !== "number" || !Number.isFinite(value)) return null;
      const stepped = Math.round((value - setting.min) / setting.step) * setting.step + setting.min;
      const clamped = Math.min(setting.max, Math.max(setting.min, stepped));
      return Math.round(clamped * 1000) / 1000;
    }
    case "choice":
      return typeof value === "string" && setting.choices.includes(value) ? value : null;
    case "boolean":
      return typeof value === "boolean" ? value : null;
    case "font":
      return isFontId(value) ? value : null;
    case "colour": {
      const hex = normalizeHex(value);
      // Opaque only: a see-through shelf or pill would show whatever is behind it.
      return hex && hex.length === 7 ? hex : null;
    }
    case "theme":
      return (setting.follow && value === "follow") || isThemeId(value) ? (value as string) : null;
    case "elements": {
      if (!Array.isArray(value)) return null;
      const out: string[] = [];
      for (const item of value) {
        if (typeof item === "string" && setting.catalog.includes(item) && !out.includes(item)) out.push(item);
      }
      return out.slice(0, setting.max);
    }
  }
}

/** Equality for setting values: lists compare item by item. */
export function sameValue(a: Value | undefined, b: Value | undefined): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, i) => item === b[i]);
  return a === b;
}

export function defaults(): Resolved {
  const out: Record<string, Value> = {};
  for (const setting of SETTINGS) out[setting.key] = setting.default;
  return out as Resolved;
}
