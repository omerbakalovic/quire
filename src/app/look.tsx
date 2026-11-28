import { Stack, useLocalSearchParams, usePreventRemove, useRouter } from "expo-router";
import { type ComponentRef, useEffect, useMemo, useRef, useState } from "react";
import { Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View, type LayoutChangeEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { findBook } from "@/domain/library";
import { t } from "@/i18n";
import { getLibrary, loadLibrary, revertCustomization, saveSetting, saveSettingsIn, saveUserTheme, useLibrary } from "@/library/store";
import { BarsEditor } from "@/look/BarsEditor";
import { LibraryPreview } from "@/look/LibraryPreview";
import { PreviewPane } from "@/look/PreviewPane";
import { ProfileBar } from "@/look/ProfileBar";
import { SettingRows } from "@/look/SettingRows";
import { SettingSlider } from "@/look/SettingSlider";
import { ThemeEditor } from "@/look/ThemeEditor";
import { ChromeProvider, chromeFor } from "@/reader/chrome";
import { appThemeId, changedSince, resolvedFor, type Customization } from "@/settings/customization";
import { formatNumber } from "@/settings/customize";
import { defaultTarget, editorLayers, isTab, layerOf, MIN_SETTINGS_HEIGHT, originOf, previewHeight, TABS, targetsFor, validTarget, type Tab, type Target } from "@/settings/look-editor";
import { THEME_IDS, type SettingKey } from "@/settings/registry";
import { barDraftChanged, barDraftValues, draftFrom, rebased, withDraft, type BarDraft, type BarEdit } from "@/settings/bar-editor";
import type { Values } from "@/settings/layers";
import { draftChanged, themesWithDraft, type Draft } from "@/settings/theme-editor";
import { themeFor } from "@/settings/themes";
import { confirm } from "@/ui/confirm";

/**
 * Reading Look (docs/customization-roadmap.md, C1): the one editor for the
 * reading look, from Settings or from Aa in a book. The top stays put:
 * profiles, text size, theme, and where changes are saved, with Revert.
 * Everything else is in tabs. Opened from a book, the book stays open under
 * this screen and follows every change; Back returns to the same place.
 */
/** The tab last open, for the next time Reading Look opens without one asked for. */
let lastTab: Tab = "text";

export default function LookScreen() {
  const params = useLocalSearchParams<{ book?: string; tab?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const library = useLibrary();
  const custom = library.custom;
  const bookId = typeof params.book === "string" && findBook(library, params.book) ? params.book : null;
  const book = bookId ? findBook(library, bookId) : null;
  const strings = t().look;
  const words = t().book;

  // Revert goes back to the saved state from when the editor opened (roadmap 2.6).
  const snapshot = useRef<Customization>(getLibrary().custom);
  const touched = useRef(false);
  useEffect(() => {
    void loadLibrary().then(() => {
      if (!touched.current) snapshot.current = getLibrary().custom;
    });
  }, []);

  const window = useWindowDimensions();
  const [preview, setPreview] = useState(true);
  // Heights of the screen and of everything fixed above the settings list, so the preview never squeezes the list out.
  const [heights, setHeights] = useState({ screen: 0, top: 0, toggle: 0, tabs: 0 });
  const measure = (part: keyof typeof heights) => (event: LayoutChangeEvent) => {
    const height = event.nativeEvent.layout.height;
    // The screen is measured without the keyboard, so the top doesn't move between fixed and scrolling while typing.
    if (part === "screen" && Keyboard.isVisible()) return;
    setHeights((old) => (old[part] === height ? old : { ...old, [part]: height }));
  };
  const free = heights.screen > 0 ? heights.screen - heights.top - heights.toggle - heights.tabs : null;
  const pinTop = free === null || free >= MIN_SETTINGS_HEIGHT;
  // The keyboard folds the preview away (kept loaded) so the field being typed into stays in view.
  // The keyboard's height while it is up, else 0. The window doesn't shrink for it (edge to edge), so the list
  // gets that much extra room at its end, and a field near the end can still scroll above it (emulator run 21).
  const [keyboard, setKeyboard] = useState(0);
  const listRef = useRef<ComponentRef<typeof ScrollView>>(null);
  useEffect(() => {
    const shown = Keyboard.addListener("keyboardDidShow", (event) => {
      setKeyboard(Math.max(1, event.endCoordinates.height));
      // Once the preview has folded, bring the field being typed into near the top of the list (emulator run 20).
      setTimeout(() => {
        const input = TextInput.State.currentlyFocusedInput();
        const content = listRef.current?.getInnerViewRef();
        if (!input || !content) return;
        input.measureLayout(content, (_x, y) => listRef.current?.scrollTo({ y: Math.max(0, y - 96), animated: true }));
      }, 150);
    });
    // Back closes the keyboard without leaving the field; leave it, so a typed value is kept as it is with Done.
    const hidden = Keyboard.addListener("keyboardDidHide", () => {
      setKeyboard(0);
      TextInput.State.currentlyFocusedInput()?.blur();
    });
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  const paneHeight = previewHeight(window, free);
  const [tab, setTabState] = useState<Tab>(isTab(params.tab) ? params.tab : lastTab);
  // Reopened from the book's Aa, Reading Look comes back on the tab last used (emulator run 33).
  const setTab = (next: Tab) => {
    lastTab = next;
    setTabState(next);
  };
  const [chosen, setTarget] = useState<Target>(() => defaultTarget(custom, bookId));
  const target = validTarget(custom, bookId, chosen);
  const layers = useMemo(() => editorLayers(custom, bookId), [custom, bookId]);
  const settings = useMemo(() => resolvedFor(custom, bookId), [custom, bookId]);
  // From a book the editor wears the book's theme; from Settings, the app theme (roadmap 2.3).
  const theme = themeFor(bookId ? settings["theme.id"] : appThemeId(custom), custom.themes);
  const chrome = chromeFor(theme);
  const profile = custom.profiles.find((p) => p.id === custom.activeProfile) ?? null;
  const changed = changedSince(custom, snapshot.current);

  // The theme editor's draft (roadmap 2.6): the preview shows it, nothing else changes until Save.
  const [draft, setDraft] = useState<Draft | null>(null);
  const [holding, setHolding] = useState(false);
  const [listHeight, setListHeight] = useState(0);
  const scrollY = useRef(0);
  // The Bars tab's draft (C5), the same way: the preview draws it with the bars shown.
  // Kept with the values it started from, so a profile or layer change under it keeps only what was edited.
  const [barEdit, setBarEdit] = useState<BarEdit | null>(null);
  const barDraft = useMemo(() => rebased(barEdit, settings), [barEdit, settings]);
  const setBarDraft = (next: BarDraft | null) => setBarEdit(next ? { base: draftFrom(settings), draft: next } : null);
  const previewSettings = useMemo(
    () => withDraft(draft ? { ...settings, "theme.id": draft.theme.id } : settings, barDraft),
    [settings, draft, barDraft],
  );
  const previewThemes = useMemo(() => themesWithDraft(custom.themes, draft), [custom.themes, draft]);

  const [notice, setNotice] = useState<{ text: string; undo?: () => void } | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showNotice = (text: string, undo?: () => void) => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    setNotice({ text, undo });
    noticeTimer.current = setTimeout(() => setNotice(null), 5000);
  };
  useEffect(() => () => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
  }, []);

  const change = (key: SettingKey, value: number | string | boolean | readonly string[] | null) => {
    touched.current = true;
    void saveSetting(layerOf(target), key, value, bookId);
  };

  const saveDraft = async (current: Draft) => {
    const name = current.theme.name.trim() || t().book.themes[current.theme.base];
    await saveUserTheme({ ...current.theme, name });
    // A new theme is put to use where Reading Look is saving, as picking it would.
    if (current.isNew) change("theme.id", current.theme.id);
    setDraft(null);
    showNotice(strings.themes.saved(name));
  };

  const saveBars = async (current: BarDraft) => {
    touched.current = true;
    await saveSettingsIn(layerOf(target), barDraftValues(current, settings) as Values, bookId);
    setBarDraft(null);
    showNotice(strings.bars.saved);
  };

  /** Header Save and the leave dialog's Save: whichever drafts are open. */
  const saveAll = async () => {
    if (draft) await saveDraft(draft);
    if (barDraft) await saveBars(barDraft);
  };
  const cancelAll = () => {
    setDraft(null);
    setBarDraft(null);
  };
  const editing = draft !== null || barDraft !== null;

  // Leaving with unsaved changes asks first: Save, Discard or Keep editing.
  const themeUnsaved = draft !== null && draftChanged(draft);
  const barsUnsaved = barDraft !== null && barDraftChanged(barDraft, settings);
  usePreventRemove(themeUnsaved || barsUnsaved, ({ repeat }) => {
    const title =
      themeUnsaved && barsUnsaved
        ? strings.bars.leaveBoth
        : themeUnsaved && draft
          ? strings.themes.leaveTitle(draft.theme.name.trim() || t().book.themes[draft.theme.base])
          : strings.bars.leaveTitle;
    confirm({
      title,
      buttons: [
        { text: strings.themes.leaveKeep, style: "cancel" },
        {
          text: strings.themes.leaveDiscard,
          style: "destructive",
          onPress: () => {
            cancelAll();
            repeat();
          },
        },
        { text: strings.themes.leaveSave, onPress: () => void saveAll().then(repeat) },
      ],
      chrome,
    });
  });

  const revert = () => {
    void revertCustomization(snapshot.current);
    showNotice(strings.reverted);
  };

  const targetName = (option: Target) =>
    option === "profile" ? strings.target.profile(profile?.name ?? "") : option === "book" ? strings.target.book : strings.target.global;
  const help =
    target === "profile" ? strings.targetHelp.profile(profile?.name ?? "") : target === "book" ? strings.targetHelp.book(book?.title ?? "") : strings.targetHelp.global;
  const bookOverrides = bookId && target !== "book" ? Object.keys(custom.books[bookId] ?? {}).length : 0;

  const chip = (key: string, text: string, on: boolean, onPress: () => void) => (
    <Pressable
      key={key}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      style={[styles.chip, { borderColor: chrome.line }, on && { backgroundColor: chrome.accent, borderColor: chrome.accent }]}
    >
      <Text style={[styles.chipText, { color: on ? chrome.onAccent : chrome.ink }, on && styles.bold]} numberOfLines={1}>
        {text}
      </Text>
    </Pressable>
  );

  const sizeOrigin = originOf(layers, target, "type.fontSize");
  const themeOrigin = originOf(layers, target, "theme.id");
  // The pinned controls have no row in the tabs, so their reset lives here.
  const note = (origin: ReturnType<typeof originOf>, key: SettingKey, name: string) => {
    if (origin.kind === "above") {
      return <Text style={[styles.small, { color: chrome.accent }]}>{origin.source === "book" ? strings.origin.book : strings.origin.profile(profile?.name ?? "")}</Text>;
    }
    if (origin.kind !== "here") return null;
    return (
      <View style={styles.noteRow}>
        <Text style={[styles.small, { color: chrome.muted }]}>{strings.origin.hereNamed(name)}</Text>
        <Pressable onPress={() => change(key, null)} accessibilityRole="button" accessibilityLabel={t().customize.resetLabel(name)} hitSlop={8}>
          <Text style={[styles.small, styles.underline, { color: chrome.accent }]}>{t().customize.reset}</Text>
        </Pressable>
      </View>
    );
  };

  // The top: fixed while the settings list keeps room under it, so a quick change is Aa → change → Back.
  // In a short window (a landscape phone) it scrolls with the list instead (emulator run 19).
  const fixedTop = (
    <View style={[styles.top, !pinTop && styles.topInList, { borderBottomColor: chrome.line }]} onLayout={measure("top")}>
      <ProfileBar custom={custom} onNotice={showNotice} />
      <SettingSlider
        settingKey="type.fontSize"
        label={strings.textSize}
        value={settings["type.fontSize"]}
        format={(v) => formatNumber("type.fontSize", v, { system: words.system, off: words.off, bookDefault: words.bookDefault })}
        onChange={(v) => change("type.fontSize", v)}
        compact
      />
      {note(sizeOrigin, "type.fontSize", strings.textSize)}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.swatches}>
        {[...THEME_IDS, ...custom.themes.map((u) => u.id)].map((id) => {
          const swatch = themeFor(id, custom.themes);
          const on = settings["theme.id"] === id;
          const name = (words.themes as Record<string, string>)[id] ?? custom.themes.find((u) => u.id === id)?.name ?? id;
          return (
            <Pressable
              key={id}
              onPress={() => (draft ? showNotice(strings.themes.locked) : change("theme.id", id))}
              accessibilityRole="button"
              accessibilityLabel={`${strings.theme}: ${name}`}
              accessibilityState={{ selected: on }}
              style={[styles.swatch, { backgroundColor: swatch.page, borderColor: on ? chrome.accent : swatch.inkMuted }, on && styles.swatchOn, draft && styles.dim]}
            >
              <Text style={[styles.swatchText, { color: swatch.ink }]}>Aa</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      {note(themeOrigin, "theme.id", strings.theme)}
      <View style={styles.targetRow}>
        <Text style={[styles.small, { color: chrome.muted }]}>{strings.savingTo}</Text>
        {/* Wraps rather than scrolls, so "This book" is never hidden off the edge (phone run 16). */}
        <View style={[styles.chips, styles.wrap]}>
          {targetsFor(custom, bookId).map((option) => chip(option, targetName(option), option === target, () => setTarget(option)))}
        </View>
      </View>
    </View>
  );

  return (
    <ChromeProvider chrome={chrome}>
      <View style={[styles.screen, { backgroundColor: chrome.panel }]} onLayout={measure("screen")}>
        <Stack.Screen
          options={{
            title: strings.title,
            headerStyle: { backgroundColor: chrome.panel },
            headerTintColor: chrome.ink,
            headerRight: () => (
              <View style={styles.headerRight}>
                {editing ? (
                  <>
                    <Pressable onPress={cancelAll} accessibilityRole="button" hitSlop={8}>
                      <Text style={[styles.headerLink, { color: chrome.ink }]}>{strings.themes.cancel}</Text>
                    </Pressable>
                    <Pressable onPress={() => void saveAll()} accessibilityRole="button" hitSlop={8}>
                      <Text style={[styles.headerLink, { color: chrome.accent }]}>{strings.themes.save}</Text>
                    </Pressable>
                  </>
                ) : null}
                {!editing && changed ? (
                  <Pressable onPress={revert} accessibilityRole="button" accessibilityLabel={strings.revertLabel} hitSlop={8}>
                    <Text style={[styles.headerLink, { color: chrome.accent }]}>{strings.revert}</Text>
                  </Pressable>
                ) : null}
                {bookId && !editing ? (
                  <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel={strings.close} hitSlop={8}>
                    <Text style={[styles.headerLink, { color: chrome.ink }]}>✕</Text>
                  </Pressable>
                ) : null}
              </View>
            ),
          }}
        />
        {pinTop ? fixedTop : null}
        {/* The live sample page (roadmap C2): the real reader page with the sample chapter. */}
        <Pressable
          onPress={() => setPreview((v) => !v)}
          disabled={paneHeight === 0}
          onLayout={measure("toggle")}
          accessibilityRole="button"
          style={[styles.previewToggle, { borderBottomColor: chrome.line }]}
        >
          <Text style={[styles.small, { color: chrome.muted }]}>
            {paneHeight === 0 ? strings.previewNoRoom : preview ? `${strings.previewHide} ▴` : `${strings.previewShow} ▾`}
          </Text>
        </Pressable>
        {preview && paneHeight > 0 ? (
          <View style={{ height: keyboard > 0 ? 0 : paneHeight }}>
            {tab === "library" ? <LibraryPreview settings={previewSettings} library={library} /> : null}
            {/* Kept loaded under the library preview, so coming back to another tab doesn't reload the page. */}
            <View style={tab === "library" ? styles.hidden : styles.fill}>
              <PreviewPane settings={previewSettings} fonts={custom.fonts} themes={previewThemes} showBars={tab === "bars"} />
            </View>
          </View>
        ) : null}
        <View style={[styles.tabs, { borderBottomColor: chrome.line }]} accessibilityRole="tablist" onLayout={measure("tabs")}>
          {TABS.map((option) => (
            <Pressable
              key={option}
              onPress={() => setTab(option)}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === option }}
              style={[styles.tab, tab === option && { borderBottomColor: chrome.accent }]}
            >
              <Text
                style={[styles.tabText, { color: tab === option ? chrome.ink : chrome.muted }, tab === option && styles.bold]}
                numberOfLines={1}
                // Seven tabs on a 360 dp screen with large text: the label shrinks rather than being cut (emulator run 40).
                adjustsFontSizeToFit
                minimumFontScale={0.6}
              >
                {strings.tabs[option]}
              </Text>
            </Pressable>
          ))}
        </View>
        <ScrollView ref={listRef} scrollEnabled={!holding} onScroll={(event) => (scrollY.current = event.nativeEvent.contentOffset.y)} scrollEventThrottle={32} onLayout={(event) => setListHeight(event.nativeEvent.layout.height)} contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 48 + keyboard }]} keyboardShouldPersistTaps="handled">
          {pinTop ? null : fixedTop}
          <Text style={[styles.small, { color: chrome.muted }]}>{help}</Text>
          {bookOverrides > 0 ? (
            <Pressable onPress={() => setTarget("book")} accessibilityRole="button">
              <Text style={[styles.small, { color: chrome.accent }]}>
                {strings.bookOverrides(bookOverrides)} {strings.editBook} ›
              </Text>
            </Pressable>
          ) : null}
          {tab === "colours" ? (
            <ThemeEditor
              custom={custom}
              current={settings["theme.id"]}
              draft={draft}
              onDraft={setDraft}
              onChoose={(id) => change("theme.id", id)}
              onNotice={showNotice}
              onActive={setHolding}
              // The part above the gesture bar: the list runs under it (emulator run 29).
              listHeight={Math.max(0, listHeight - insets.bottom)}
              onReveal={(view) => {
                const content = listRef.current?.getInnerViewRef();
                if (!view || !content) return;
                view.measureLayout(content, (_x, y) => listRef.current?.scrollTo({ y: Math.max(0, y - 8), animated: true }));
              }}
            />
          ) : null}
          {tab === "bars" ? (
            <BarsEditor
              settings={settings}
              draft={barDraft}
              onDraft={setBarDraft}
              onNotice={showNotice}
              onActive={setHolding}
              onReveal={(view) => {
                const content = listRef.current?.getInnerViewRef();
                if (!view || !content) return;
                // As little scrolling as shows the whole panel above the gesture bar, so the item stays in view too.
                view.measureLayout(content, (_x, y, _w, height) => {
                  const visible = Math.max(0, listHeight - insets.bottom);
                  const bottom = y + height + 8 - visible;
                  if (bottom > scrollY.current) listRef.current?.scrollTo({ y: Math.min(bottom, Math.max(0, y - 8)), animated: true });
                  else if (y - 8 < scrollY.current) listRef.current?.scrollTo({ y: Math.max(0, y - 8), animated: true });
                });
              }}
            />
          ) : null}
          {tab === "colours" && draft ? null : (
            <SettingRows tab={tab} layers={layers} target={target} custom={custom} bookId={bookId} onChange={change} onActive={setHolding} />
          )}
        </ScrollView>
        {notice ? (
          <View style={[styles.notice, { bottom: insets.bottom + 16, backgroundColor: chrome.ink }]}>
            <Text style={[styles.noticeText, { color: chrome.panel }]}>{notice.text}</Text>
            {notice.undo ? (
              <Pressable
                onPress={() => {
                  notice.undo?.();
                  setNotice(null);
                }}
                accessibilityRole="button"
                hitSlop={8}
              >
                <Text style={[styles.noticeText, styles.bold, { color: chrome.panel }]}>{strings.undo}</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>
    </ChromeProvider>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  hidden: { display: "none" },
  screen: { flex: 1 },
  top: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 6, gap: 4, borderBottomWidth: StyleSheet.hairlineWidth },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 18 },
  headerLink: { fontSize: 16, fontWeight: "600" },
  chips: { flexDirection: "row", gap: 8, alignItems: "center" },
  chip: { minHeight: 36, maxWidth: 220, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, justifyContent: "center" },
  chipText: { fontSize: 14 },
  bold: { fontWeight: "600" },
  small: { fontSize: 13, lineHeight: 18 },
  noteRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  underline: { textDecorationLine: "underline" },
  swatches: { flexDirection: "row", gap: 10, paddingVertical: 2 },
  swatch: { width: 40, height: 40, borderRadius: 20, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  swatchOn: { borderWidth: 3 },
  dim: { opacity: 0.4 },
  swatchText: { fontSize: 14, fontWeight: "600" },
  targetRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  wrap: { flex: 1, flexWrap: "wrap" },
  previewToggle: { minHeight: 32, alignItems: "center", justifyContent: "center", borderBottomWidth: StyleSheet.hairlineWidth },
  tabs: { flexDirection: "row", borderBottomWidth: StyleSheet.hairlineWidth },
  tab: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderBottomWidth: 2, borderBottomColor: "transparent" },
  tabText: { fontSize: 13 },
  body: { padding: 16, gap: 10 },
  topInList: { marginHorizontal: -16, marginTop: -16 },
  notice: { position: "absolute", left: 16, right: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, padding: 14, borderRadius: 10 },
  noticeText: { fontSize: 15, flexShrink: 1 },
});
