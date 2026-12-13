import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { t } from "@/i18n";
import { BAND_PX, bandsOf, slotElements, slotText, splitAtRibbon, type AmbientInfo, type AmbientSlot } from "@/settings/layout";
import { AMBIENT_SLOTS, type Resolved } from "@/settings/registry";
import type { ThemeTokens } from "@/settings/themes";
import { Ribbon } from "@/ui/Ribbon";

import { useBattery } from "./useBattery";
import { useGoTaps } from "./useGoTaps";

type Insets = { top: number; bottom: number; left: number; right: number };

type Props = {
  settings: Resolved;
  theme: ThemeTokens;
  insets: Insets;
  /** In scroll mode the text runs under the bands, so they get the page colour behind them. */
  scrolled: boolean;
  info: Omit<AmbientInfo, "now" | "battery">;
  /** The reading bookmark, for the ribbon element (C7b): whether there is one, and its chapter. */
  mark?: { chapter: string | null } | null;
  onMarkGo?: () => void;
  onMarkHint?: () => void;
};

/** The page's top and bottom margin, as the reader page sizes it (src/reader-page/app.js, applyMargin). */
export function pageMargin(insets: Insets, band: number): number {
  return Math.max(48, Math.round(Math.max(insets.top, insets.bottom) + 12 + band));
}

/**
 * The header and footer lines (layout slots): book and chapter titles, page,
 * time left, percent, clock, battery, in the page's margin bands in the theme's muted ink. Only
 * the bookmark ribbon (C7b) takes touches; everywhere else taps still reach the page.
 */
export function AmbientBands({ settings, theme, insets, scrolled, info, mark = null, onMarkGo, onMarkHint }: Props) {
  const strings = t().book;
  const bands = bandsOf(settings);
  const usesClock = AMBIENT_SLOTS.some((slot) => settings[slot].includes("clock"));
  const now = useMinute(usesClock);
  const battery = useBattery(AMBIENT_SLOTS.some((slot) => settings[slot].includes("battery")));
  const press = useGoTaps(settings["bookmark.goActivation.control"], onMarkGo, onMarkHint);
  if (!bands.top && !bands.bottom) return null;
  const margin = pageMargin(insets, BAND_PX);
  const words = {
    pageOf: strings.pageOf,
    pagesLeft: strings.pagesLeft,
    lastPage: strings.lastPage,
    leftInChapter: strings.leftInChapter,
    leftInBook: strings.leftInBook,
    battery: strings.battery,
  };
  const full = { ...info, now, battery };
  const ink = { color: theme.inkMuted };
  // One slot: its text, with the bookmark ribbon drawn where it sits in the slot's order. Only the ribbon takes touches.
  const slot = (key: AmbientSlot, side: "left" | "center" | "right") => {
    const { before, ribbon, after } = splitAtRibbon(slotElements(settings, key));
    const head = slotText(before, full, words);
    const tail = slotText(after, full, words);
    if (!ribbon) {
      // Wrapped in a View: a Text alone can still take the touch on Android (emulator run 45), and only the ribbon may.
      return (
        <View key={side} pointerEvents="none" style={styles.text}>
          <Text numberOfLines={1} style={[styles.text, styles[side], ink]}>
            {head}
          </Text>
        </View>
      );
    }
    const chapter = settings["bookmark.ribbonChapter"] && mark?.chapter ? mark.chapter : null;
    return (
      <View key={side} pointerEvents="box-none" style={[styles.slot, styles[`${side}Slot`]]}>
        {head ? (
          <View pointerEvents="none" style={styles.partBox}>
            <Text numberOfLines={1} style={[styles.part, ink]}>
              {head}
            </Text>
          </View>
        ) : null}
        <Pressable
          onPress={press}
          accessibilityRole="button"
          accessibilityLabel={t().book.markGo}
          accessibilityHint={settings["bookmark.goActivation.control"] === "doubleTap" ? t().book.markDoubleTapHint : undefined}
          hitSlop={12}
          style={[styles.ribbon, !mark && styles.dim]}
        >
          <Ribbon color={theme.inkMuted} size={14} />
          {chapter ? (
            <Text numberOfLines={1} style={[styles.part, ink]}>
              {chapter}
            </Text>
          ) : null}
        </Pressable>
        {tail ? (
          <View pointerEvents="none" style={styles.partBox}>
            <Text numberOfLines={1} style={[styles.part, ink]}>
              {tail}
            </Text>
          </View>
        ) : null}
      </View>
    );
  };
  const line = (slots: [AmbientSlot, AmbientSlot, AmbientSlot], key: "top" | "bottom") => {
    const centre = slotElements(settings, slots[1]);
    const centerUsed = centre.includes("bookmarkRibbon") || slotText(centre, full, words) !== "";
    const edge = key === "top" ? insets.top : insets.bottom;
    return (
      <View
        key={key}
        pointerEvents="box-none"
        style={[
          styles.band,
          key === "top" ? { top: 0, paddingTop: edge } : { bottom: 0, paddingBottom: edge },
          { height: margin, paddingLeft: 16 + insets.left, paddingRight: 16 + insets.right },
          scrolled && { backgroundColor: theme.page },
        ]}
      >
        {slot(slots[0], "left")}
        {/* An empty centre gives its width to the sides, so "7 pages left in chapter" fits. */}
        {centerUsed ? slot(slots[1], "center") : null}
        {slot(slots[2], "right")}
      </View>
    );
  };
  return (
    <>
      {bands.top ? line(["layout.header.left", "layout.header.center", "layout.header.right"], "top") : null}
      {bands.bottom ? line(["layout.footer.left", "layout.footer.center", "layout.footer.right"], "bottom") : null}
    </>
  );
}

/** The current time, updated on the minute, only while something shows a clock. */
function useMinute(active: boolean): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!active) return;
    setNow(new Date());
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const date = new Date();
      setNow(date);
      timer = setTimeout(tick, 60_000 - (date.getSeconds() * 1000 + date.getMilliseconds()) + 50);
    };
    timer = setTimeout(tick, 60_000 - (new Date().getSeconds() * 1000) + 50);
    return () => clearTimeout(timer);
  }, [active]);
  return now;
}

const styles = StyleSheet.create({
  band: { position: "absolute", left: 0, right: 0, flexDirection: "row", alignItems: "center", gap: 8 },
  text: { flex: 1, fontSize: 12, letterSpacing: 0.2 },
  left: { textAlign: "left" },
  center: { textAlign: "center" },
  right: { textAlign: "right" },
  slot: { flex: 1, flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 },
  leftSlot: { justifyContent: "flex-start" },
  centerSlot: { justifyContent: "center" },
  rightSlot: { justifyContent: "flex-end" },
  part: { fontSize: 12, letterSpacing: 0.2, flexShrink: 1 },
  partBox: { flexShrink: 1 },
  ribbon: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, flexShrink: 1, minHeight: 24, minWidth: 24 },
  dim: { opacity: 0.4 },
});
