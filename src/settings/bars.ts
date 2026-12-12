import { BARS, BOOKMARK_CONTROLS, CONTROL_SLOTS, settingFor, ZONES, type Resolved, type SettingKey } from "./registry.ts";

/**
 * The control bars' zones (docs/customization-roadmap.md, C5), kept free of
 * React so the reader, the preview and the tests lay them out the same way.
 */
export type Bar = (typeof BARS)[number];
export type Zone = (typeof ZONES)[number];

/** Controls that take the free width of their row. */
export const GROWERS: readonly string[] = ["slider", "title"];

export function zoneKey(bar: Bar, zone: Zone): SettingKey {
  return `layout.${bar}.${zone}` as SettingKey;
}

export function arrangeKey(bar: Bar): SettingKey {
  return `layout.${bar}.arrange` as SettingKey;
}

/** The single list each bar had before zones, and the zone that drew like it. */
const LEGACY: Record<Bar, { key: string; zone: Zone }> = {
  top: { key: "layout.topBar", zone: "start" },
  quick: { key: "layout.quickRow", zone: "center" },
  bottom: { key: "layout.bottomBar", zone: "center" },
};

/**
 * Saved layers from before C5 (rule 3.4): a bar's list moves into the zone
 * that draws it in the same place, and the bar keeps its old arrangement
 * (a row without a slider or title spread its controls across). A layer that
 * already has zones for that bar keeps them.
 */
export function migrateBars(raw: Record<string, unknown>): Record<string, unknown> {
  let out = raw;
  for (const bar of BARS) {
    const { key, zone } = LEGACY[bar];
    if (!(key in raw)) continue;
    if (out === raw) out = { ...raw };
    const list = raw[key];
    delete out[key];
    if (ZONES.some((z) => zoneKey(bar, z) in raw) || !Array.isArray(list)) continue;
    for (const z of ZONES) out[zoneKey(bar, z)] = z === zone ? list : [];
    out[arrangeKey(bar)] = list.some((item) => GROWERS.includes(item)) ? "zones" : "spread";
  }
  return out;
}

export type ZoneLayout = {
  /** "all" when the bar spreads its controls over the whole row. */
  zone: Zone | "all";
  items: string[];
  /** Takes the free width of the row. */
  grow: boolean;
  justify: "flex-start" | "center" | "flex-end" | "space-between";
};

const JUSTIFY: Record<Zone, ZoneLayout["justify"]> = { start: "flex-start", center: "center", end: "flex-end" };

/**
 * One bar's row. With zones, start sits left, centre in the middle and end
 * right; a zone holding a slider or the title takes the free width. Spread puts
 * every control evenly across the row. `placed` holds controls already drawn in
 * an earlier bar: a control is drawn once, in the first place it appears.
 */
export function barRow(settings: Resolved, bar: Bar, placed: Set<string> = new Set()): ZoneLayout[] {
  const hidden: readonly string[] = settings["bookmark.enabled"] ? [] : BOOKMARK_CONTROLS;
  const zones = ZONES.map((zone) => {
    const items = (settings[zoneKey(bar, zone)] as readonly string[]).filter((item) => !placed.has(item) && !hidden.includes(item));
    for (const item of items) placed.add(item);
    return { zone, items };
  });
  if (zones.every((z) => z.items.length === 0)) return [];
  const growing = zones.some((z) => z.items.some((item) => GROWERS.includes(item)));
  if (settings[arrangeKey(bar)] === "spread") {
    const items = zones.flatMap((z) => z.items);
    return [{ zone: "all", items, grow: true, justify: growing ? "flex-start" : "space-between" }];
  }
  return zones.map(({ zone, items }) => {
    const grows = items.some((item) => GROWERS.includes(item));
    // Without a growing zone, start and end share the sides equally so the centre stays centred.
    const grow = growing ? grows : zone !== "center";
    return { zone, items, grow, justify: grows ? "flex-start" : JUSTIFY[zone] };
  });
}

/** Where turning the reading bookmark on puts its controls, in order of preference: the top bar's free end first. */
const BOOKMARK_HOMES: readonly SettingKey[] = ["layout.top.end", "layout.top.center", "layout.bottom.end", "layout.quick.end"] as SettingKey[];

/**
 * The values to write when the reading bookmark is turned on or off (C7).
 * On, Set and Go join the bars, unless one of them is already placed (the
 * reader put it somewhere before); off, the bars keep them but draw nothing.
 */
export function bookmarkToggle(settings: Resolved, enabled: boolean): Partial<Record<SettingKey, unknown>> {
  const out: Partial<Record<SettingKey, unknown>> = { "bookmark.enabled": enabled };
  if (!enabled) return out;
  const placed = CONTROL_SLOTS.some((key) => (settings[key] as readonly string[]).some((item) => (BOOKMARK_CONTROLS as readonly string[]).includes(item)));
  if (placed) return out;
  for (const key of BOOKMARK_HOMES) {
    const items = settings[key] as readonly string[];
    const setting = settingFor(key);
    const max = setting && setting.type === "elements" ? setting.max : 0;
    if (items.length + BOOKMARK_CONTROLS.length <= max) {
      out[key] = [...items, ...BOOKMARK_CONTROLS];
      return out;
    }
  }
  return out;
}

/** All three bars, each control drawn once. */
export function barRows(settings: Resolved): Record<Bar, ZoneLayout[]> {
  const placed = new Set<string>();
  return { top: barRow(settings, "top", placed), quick: barRow(settings, "quick", placed), bottom: barRow(settings, "bottom", placed) };
}

/** Every control in a bar, in drawing order. */
export function barItems(settings: Resolved, bar: Bar): string[] {
  return ZONES.flatMap((zone) => settings[zoneKey(bar, zone)] as readonly string[]);
}

type Insets = { top: number; bottom: number; left: number; right: number };

export type BarFrame = {
  left: `${number}%`;
  right: `${number}%`;
  /** Distance from its screen edge (the top bar from the top, the bottom panel from the bottom). */
  edge: number;
  marginHorizontal: number;
  paddingTop: number;
  paddingBottom: number;
  paddingLeft: number;
  paddingRight: number;
  radius: number;
  background: "solid" | "translucent" | "none";
};

const FLOAT_GAP = 8;

/**
 * Where a bar sits and how it is padded (bar style, C5). Attached, it runs to
 * the screen edge and pads itself past the system bars, as before. Floating, it
 * stands clear of them by a small gap, with side margins. Narrower than the
 * screen, it is centred. The defaults give the bars Quire drew before.
 */
export function barFrame(settings: Resolved, which: "top" | "bottom", insets: Insets): BarFrame {
  const width = settings[`bar.${which}.width`];
  const floating = settings[`bar.${which}.placement`] === "floating";
  const compact = settings["bar.height"] === "compact";
  const side = (100 - width) / 2;
  const inset = which === "top" ? insets.top : insets.bottom;
  const near = which === "top" ? (compact ? 2 : 6) : compact ? 2 : 8;
  const far = which === "top" ? (compact ? 4 : 10) : compact ? 0 : 4;
  return {
    left: `${side}%`,
    right: `${side}%`,
    edge: floating ? inset + FLOAT_GAP : 0,
    marginHorizontal: floating ? 12 : 0,
    paddingTop: which === "top" ? (floating ? near : inset + near) : far,
    paddingBottom: which === "top" ? far : floating ? near : inset + near,
    paddingLeft: (floating ? 12 : 16) + (floating || side > 0 ? 0 : insets.left),
    paddingRight: (floating ? 12 : 16) + (floating || side > 0 ? 0 : insets.right),
    radius: settings[`bar.${which}.radius`],
    background: settings[`bar.${which}.background`],
  };
}

/** Font sizes for the controls' labels at each control size; touch targets stay 44 dp whatever the size. */
export const CONTROL_TEXT: Record<string, { label: number; title: number; small: number }> = {
  small: { label: 15, title: 14, small: 12 },
  medium: { label: 18, title: 16, small: 14 },
  large: { label: 22, title: 19, small: 16 },
};
