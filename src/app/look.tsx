import { Stack, useLocalSearchParams, usePreventRemove, useRouter } from "expo-router";
import { type ComponentRef, useEffect, useMemo, useRef, useState } from "react";
import { Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View, type LayoutChangeEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { findBook } from "@/domain/library";
import { t } from "@/i18n";
import {
  getLibrary,
  loadLibrary,
  resetBookGroups,
  resetGlobalGroups,
  resetProfileGroups,
  revertCustomization,
  saveSetting,
  saveSettingsIn,
  saveUserTheme,
  useLibrary,
} from "@/library/store";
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
import {
  defaultTarget,
  editorLayers,
  isTab,
  layerOf,
  originOf,
  PREVIEW_SHARE,
  previewHeight,
  TAB_GROUPS,
  TABS,
  targetsFor,
  validTarget,
  type Tab,
  type Target,
} from "@/settings/look-editor";
import { THEME_IDS, TURN_STYLES, type SettingKey } from "@/settings/registry";
import { EMPTY_HISTORY, popStep, recordChange, type UndoHistory } from "@/settings/undo";
import { barDraftChanged, barDraftValues, draftFrom, rebased, withDraft, type BarDraft, type BarEdit } from "@/settings/bar-editor";
import type { Values } from "@/settings/layers";
import { draftChanged, themesWithDraft, type Draft } from "@/settings/theme-editor";
import { themeFor } from "@/settings/themes";
import { confirm } from "@/ui/confirm";

/**
 * Reading Look (docs/customization-roadmap.md, C1): the one editor for the
 * reading look, from Settings or from Aa in a book. Its main page holds the
 * quick things (profile, text size, theme, where changes are saved) and a
 * list of sections; each section opens as a page of its own, so its settings
 * get the screen rather than a strip under the preview (Omer, 2026-12-02).
 * Every page says where it is and what is being edited, and has Undo.
 * Opened from a book, the book stays open under this screen and follows every
 * change; Back returns to the same place.
 */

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
  const [heights, setHeights] = useState({ screen: 0, context: 0, toggle: 0 });
  const measure = (part: keyof typeof heights) => (event: LayoutChangeEvent) => {
    const height = event.nativeEvent.layout.height;
    // The screen is measured without the keyboard, so the top doesn't move between fixed and scrolling while typing.
    if (part === "screen" && Keyboard.isVisible()) return;
    setHeights((old) => (old[part] === height ? old : { ...old, [part]: height }));
  };
  const free = heights.screen > 0 ? heights.screen - heights.context - heights.toggle : null;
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
  // The open section, or null for the main page. Asked for by name (Settings' "Library look"), it opens
  // straight away, and Back leaves Reading look rather than stopping at the main page.
  const [section, setSection] = useState<Tab | null>(isTab(params.tab) ? params.tab : null);
  const [direct, setDirect] = useState(isTab(params.tab));
  const tab: Tab = section ?? "text";
  const paneHeight = previewHeight(window, free, section === null ? PREVIEW_SHARE.hub : section === "turns" ? PREVIEW_SHARE.turns : PREVIEW_SHARE.section);
  // A style picked on the Turns page plays once on the sample page.
  const [demo, setDemo] = useState(0);
  const [chosen, setTarget] = useState<Target>(() => defaultTarget(custom, bookId));
  const target = validTarget(custom, bookId, chosen);
  const layers = useMemo(() => editorLayers(custom, bookId), [custom, bookId]);
  const settings = useMemo(() => resolvedFor(custom, bookId), [custom, bookId]);
  // From a book the editor wears the book's theme; from Settings, the app theme (roadmap 2.3).
  const theme = themeFor(bookId ? settings["theme.id"] : appThemeId(custom), custom.themes);
  const chrome = chromeFor(theme);
  const profile = custom.profiles.find((p) => p.id === custom.activeProfile) ?? null;
  const changed = changedSince(custom, snapshot.current);

  // Undo, one step at a time, through every change made since Reading look opened (Omer, 2026-12-02).
  const [history, setHistory] = useState<UndoHistory>(EMPTY_HISTORY);
  const seen = useRef<Customization | null>(null);
  const undoing = useRef(false);
  // Set while a section reset is being saved, so its own change keeps the notice's Undo.
  const resetPending = useRef(false);
  useEffect(() => {
    void loadLibrary().then(() => {
      // Changes count from the library as loaded, not from the empty one before it.
      seen.current ??= getLibrary().custom;
    });
  }, []);
  useEffect(() => {
    const before = seen.current;
    if (before === null) return;
    seen.current = custom;
    if (undoing.current) {
      undoing.current = false;
      return;
    }
    // A reset's notice offers Undo for that reset only: any later change takes the offer away.
    if (resetPending.current) resetPending.current = false;
    else setNotice((n) => (n?.undo ? { text: n.text } : n));
    if (before !== custom) setHistory((h) => recordChange(h, before, custom, Date.now()));
  }, [custom]);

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
    // An offer to undo stays a little longer (run 44: a tap on it came too late).
    noticeTimer.current = setTimeout(() => setNotice(null), undo ? 7000 : 4000);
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
  // Back from a section goes to the main page (unless the section was opened by name); unsaved drafts ask first.
  // ✕ closes Reading look from any page, straight back to the book.
  const [closing, setClosing] = useState(false);
  useEffect(() => {
    if (closing) router.back();
  }, [closing, router]);
  const leavingSection = section !== null && !direct && !closing;
  // From the main page ✕ leaves at once; from a section it waits one render so leaving the section isn't asked first.
  // Run 51: going through the effect every time cost a frame, and a quick tap after it missed the page.
  const close = () => (leavingSection ? setClosing(true) : router.back());
  usePreventRemove(themeUnsaved || barsUnsaved || leavingSection, ({ repeat }) => {
    const go = () => (leavingSection ? toMain() : repeat());
    if (!themeUnsaved && !barsUnsaved) {
      go();
      return;
    }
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
            go();
          },
        },
        { text: strings.themes.leaveSave, onPress: () => void saveAll().then(go) },
      ],
      chrome,
    });
  });

  const revert = () => {
    void revertCustomization(snapshot.current);
    setHistory(EMPTY_HISTORY);
    undoing.current = true;
    showNotice(strings.reverted);
  };

  // Read at press time, so an Undo offered in a notice undoes the change it announced.
  const historyRef = useRef(history);
  historyRef.current = history;
  const undo = () => {
    const step = popStep(historyRef.current);
    if (!step) {
      showNotice(strings.nothingToUndo);
      return;
    }
    undoing.current = true;
    setHistory(step.history);
    void revertCustomization(step.to);
    showNotice(strings.undone);
  };

  /**
   * Reset a section: what the target layer sets for its groups is cleared.
   * The notice's Undo brings back exactly the look from before this reset, and
   * only until another change is made; a reset that changed nothing offers no Undo.
   */
  const resetSection = async (which: Tab) => {
    touched.current = true;
    const groups = [...TAB_GROUPS[which]];
    const before = getLibrary().custom;
    resetPending.current = true;
    if (target === "book" && bookId) await resetBookGroups(bookId, groups);
    else if (target === "profile") await resetProfileGroups(groups);
    else await resetGlobalGroups(groups);
    if (!changedSince(getLibrary().custom, before)) {
      resetPending.current = false;
      showNotice(strings.resetNothing(strings.tabs[which]));
      return;
    }
    showNotice(strings.resetDone(strings.tabs[which]), () => {
      const h = historyRef.current;
      const top = h.steps[h.steps.length - 1];
      if (top === before) setHistory(h.steps.length > 0 ? { steps: h.steps.slice(0, -1), lastAt: 0 } : h);
      undoing.current = true;
      void revertCustomization(before);
      showNotice(strings.undone);
    });
  };

  // The main page comes back where it was left (emulator run 44), not at the top.
  const mainScrollY = useRef(0);
  const restoreMain = useRef(false);
  const openSection = (next: Tab) => {
    mainScrollY.current = scrollY.current;
    scrollY.current = 0;
    setSection(next);
  };
  const toMain = () => {
    setDirect(false);
    restoreMain.current = true;
    setSection(null);
  };
  useEffect(() => {
    if (section !== null || !restoreMain.current) return;
    restoreMain.current = false;
    const y = mainScrollY.current;
    // After the main page has laid out its rows.
    requestAnimationFrame(() => listRef.current?.scrollTo({ y, animated: false }));
  }, [section]);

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

  const themeName = (id: string) => (words.themes as Record<string, string>)[id] ?? custom.themes.find((u) => u.id === id)?.name ?? id;

  /** Where changes go, picked from a short list. */
  const pickTarget = () =>
    confirm({
      title: strings.savingPick,
      body: help,
      chrome,
      buttons: [
        ...targetsFor(custom, bookId).map((option) => ({ text: (option === target ? "✓ " : "") + targetName(option), onPress: () => setTarget(option) })),
        { text: strings.themes.cancel, style: "cancel" as const },
      ],
    });

  // Every page says where it is and what is being edited, so it is clear what a change will touch (Omer, 2026-12-02).
  const context = (
    <View style={[styles.context, { borderBottomColor: chrome.line }]} onLayout={measure("context")}>
      <View style={styles.path} accessibilityRole="header">
        {section === null ? (
          <Text style={[styles.pathText, styles.bold, { color: chrome.ink }]}>{strings.path}</Text>
        ) : (
          <>
            <Pressable onPress={toMain} accessibilityRole="link" accessibilityLabel={strings.pathHome} hitSlop={8}>
              <Text style={[styles.pathText, { color: chrome.accent }]}>{strings.path}</Text>
            </Pressable>
            <Text style={[styles.pathText, { color: chrome.muted }]}>›</Text>
            <Text style={[styles.pathText, styles.bold, { color: chrome.ink }]}>{strings.tabs[section]}</Text>
          </>
        )}
      </View>
      <View style={styles.editing}>
        <Text style={[styles.small, { color: chrome.muted }]} numberOfLines={1}>
          {[
            profile ? strings.editingProfile(profile.name) : strings.editingNoProfile,
            draft ? strings.editingDraft(draft.theme.name.trim() || themeName(draft.theme.base)) : strings.editingTheme(themeName(settings["theme.id"])),
          ].join("  ·  ")}
        </Text>
        <Pressable onPress={pickTarget} accessibilityRole="button" accessibilityHint={help} hitSlop={6} style={[styles.targetChip, { borderColor: chrome.line }]}>
          <Text style={[styles.small, { color: chrome.ink }]} numberOfLines={1}>
            {strings.savingShort(targetName(target))} ▾
          </Text>
        </Pressable>
      </View>
    </View>
  );

  // The main page's quick things: a one-tap change is Aa → change → Back.
  const quick = (
    <View style={styles.quick}>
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
          return (
            <Pressable
              key={id}
              onPress={() => (draft ? showNotice(strings.themes.locked) : change("theme.id", id))}
              accessibilityRole="button"
              accessibilityLabel={`${strings.theme}: ${themeName(id)}`}
              accessibilityState={{ selected: on }}
              style={[styles.swatch, { backgroundColor: swatch.page, borderColor: on ? chrome.accent : swatch.inkMuted }, on && styles.swatchOn, draft && styles.dim]}
            >
              <Text style={[styles.swatchText, { color: swatch.ink }]}>Aa</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      {note(themeOrigin, "theme.id", strings.theme)}
    </View>
  );

  const sectionList = (
    <View style={styles.sections}>
      <Text style={[styles.small, { color: chrome.muted }]}>{strings.sections}</Text>
      {TABS.map((option) => (
        <Pressable
          key={option}
          onPress={() => openSection(option)}
          accessibilityRole="button"
          accessibilityHint={strings.sectionHelp[option]}
          style={({ pressed }) => [styles.sectionRow, { borderColor: chrome.line }, pressed && styles.pressed]}
        >
          <View style={styles.sectionText}>
            <Text style={[styles.sectionName, { color: chrome.ink }]}>{strings.tabs[option]}</Text>
            <Text style={[styles.small, { color: chrome.muted }]} numberOfLines={2}>
              {strings.sectionHelp[option]}
            </Text>
          </View>
          <Text style={[styles.chevron, { color: chrome.muted }]}>›</Text>
        </Pressable>
      ))}
      {changed ? (
        <Pressable onPress={revert} accessibilityRole="button" accessibilityLabel={strings.revertLabel} style={styles.revertRow} hitSlop={6}>
          <Text style={[styles.small, styles.underline, { color: chrome.accent }]}>{strings.revertAll}</Text>
        </Pressable>
      ) : null}
    </View>
  );

  // The Turns page: the sample page is where styles are tried. A tap on its sides turns it; a style picked
  // here plays on it at once (Omer, 2026-12-02: turns should be tried on the page, not picked from a list).
  const turnStrip =
    section === "turns" ? (
      <View style={[styles.turnStrip, { backgroundColor: chrome.panel, borderTopColor: chrome.line }]}>
        <Text style={[styles.small, { color: chrome.muted }]}>{strings.turnsHint}</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} accessibilityLabel={strings.turnStyles}>
          {TURN_STYLES.map((option) =>
            chip(option, t().customize.turns[option] ?? option, settings["turn.style"] === option, () => {
              change("turn.style", option);
              if (option !== "none") setDemo((n) => n + 1);
            }),
          )}
        </ScrollView>
      </View>
    ) : null;

  return (
    <ChromeProvider chrome={chrome}>
      <View style={[styles.screen, { backgroundColor: chrome.panel }]} onLayout={measure("screen")}>
        <Stack.Screen
          options={{
            title: section === null ? strings.title : strings.tabs[section],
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
                {!editing && history.steps.length > 0 ? (
                  <Pressable onPress={undo} accessibilityRole="button" accessibilityLabel={strings.undoLabel} hitSlop={8}>
                    <Text style={[styles.headerLink, { color: chrome.accent }]}>↶ {strings.undoStep}</Text>
                  </Pressable>
                ) : null}
                {bookId && !editing ? (
                  <Pressable onPress={close} accessibilityRole="button" accessibilityLabel={strings.close} hitSlop={8}>
                    <Text style={[styles.headerLink, { color: chrome.ink }]}>✕</Text>
                  </Pressable>
                ) : null}
              </View>
            ),
          }}
        />
        {context}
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
            {section === "library" ? <LibraryPreview settings={previewSettings} library={library} /> : null}
            {/* Kept loaded under the library preview, so coming back to another page doesn't reload the sample. */}
            <View style={section === "library" ? styles.hidden : styles.fill}>
              <PreviewPane
                settings={previewSettings}
                fonts={custom.fonts}
                themes={previewThemes}
                showBars={section === "bars"}
                turns={section === "turns" ? { style: settings["turn.style"], durationMs: settings["turn.duration"], demo } : undefined}
              />
            </View>
          </View>
        ) : null}
        {turnStrip}
        <ScrollView
          ref={listRef}
          key={section ?? "main"}
          scrollEnabled={!holding}
          onScroll={(event) => (scrollY.current = event.nativeEvent.contentOffset.y)}
          scrollEventThrottle={32}
          onLayout={(event) => setListHeight(event.nativeEvent.layout.height)}
          contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 48 + keyboard }]}
          keyboardShouldPersistTaps="handled"
        >
          {section === null ? (
            <>
              {quick}
              {bookOverrides > 0 ? (
                <Pressable onPress={() => setTarget("book")} accessibilityRole="button">
                  <Text style={[styles.small, { color: chrome.accent }]}>
                    {strings.bookOverrides(bookOverrides)} {strings.editBook} ›
                  </Text>
                </Pressable>
              ) : null}
              {sectionList}
            </>
          ) : (
            <>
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
              {editing ? null : (
                <View style={styles.resetBox}>
                  <Pressable
                    onPress={() => void resetSection(tab)}
                    accessibilityRole="button"
                    accessibilityHint={strings.resetSectionHelp}
                    style={[styles.resetButton, { borderColor: chrome.line }]}
                  >
                    <Text style={[styles.chipText, { color: chrome.danger }]}>{strings.resetSection(strings.tabs[tab])}</Text>
                  </Pressable>
                  <Text style={[styles.small, { color: chrome.muted }]}>{strings.resetSectionHelp}</Text>
                </View>
              )}
            </>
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
  context: { paddingHorizontal: 16, paddingVertical: 6, gap: 4, borderBottomWidth: StyleSheet.hairlineWidth },
  path: { flexDirection: "row", alignItems: "center", gap: 6 },
  pathText: { fontSize: 14 },
  editing: { flexDirection: "row", alignItems: "center", gap: 8, justifyContent: "space-between" },
  targetChip: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 3, flexShrink: 1, maxWidth: "55%" },
  quick: { gap: 4 },
  sections: { gap: 8, marginTop: 8 },
  sectionRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingHorizontal: 14, paddingVertical: 10, borderWidth: 1, borderRadius: 12 },
  sectionText: { flex: 1, gap: 2 },
  sectionName: { fontSize: 16, fontWeight: "600" },
  chevron: { fontSize: 22 },
  pressed: { opacity: 0.6 },
  revertRow: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  turnStrip: { paddingHorizontal: 16, paddingVertical: 8, gap: 6, borderTopWidth: StyleSheet.hairlineWidth },
  resetBox: { marginTop: 16, gap: 6 },
  resetButton: { alignSelf: "flex-start", minHeight: 40, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, justifyContent: "center" },
  previewToggle: { minHeight: 32, alignItems: "center", justifyContent: "center", borderBottomWidth: StyleSheet.hairlineWidth },
  body: { padding: 16, gap: 10 },
  notice: { position: "absolute", left: 16, right: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, padding: 14, borderRadius: 10 },
  noticeText: { fontSize: 15, flexShrink: 1 },
});
