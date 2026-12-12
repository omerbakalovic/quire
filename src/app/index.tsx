import { getDocumentAsync } from "expo-document-picker";
import { Redirect, Stack, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, FlatList, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { sortedBooks, type LibraryBook } from "@/domain/library";
import { editionLabels, PALETTE, textOn, type LibraryLook } from "@/domain/library-look";
import { BookRow } from "@/library/BookRow";
import { ColorPicker } from "@/look/ColorPicker";
import { resolvedFor } from "@/settings/customization";
import { shelfOf } from "@/settings/shelf";
import { t } from "@/i18n";
import { useChrome } from "@/reader/chrome";
import { confirm } from "@/ui/confirm";
import {
  importFiles,
  loadLibrary,
  measureMissingCovers,
  rememberColour,
  removeFromLibrary,
  saveBookColor,
  saveReadingMark,
  useLibrary,
  type ImportSummary,
} from "@/library/store";
import {
  appendNote,
  launchCheck,
  onIncomingBooks,
  takeIncomingBooks,
  takePendingImports,
  type IncomingBook,
} from "@/renderer/book-url";

type ImportSource = "pick" | "incoming" | "import";

function summarize(results: ImportSummary[]): string {
  const strings = t().library;
  const count = (kind: string) => results.filter((result) => result.outcome.kind === kind).length;
  const lines = [
    count("added") ? strings.added(count("added")) : null,
    count("duplicate") ? strings.duplicates(count("duplicate")) : null,
    count("drm") ? strings.drm(count("drm")) : null,
    count("not-epub") ? strings.notEpub(count("not-epub")) : null,
    count("error") ? strings.failed(count("error")) : null,
  ];
  const failures = results
    .filter((result) => result.outcome.kind !== "added" && result.outcome.kind !== "duplicate")
    .map((result) => `• ${result.name}`);
  return [...lines.filter(Boolean), ...failures].join("\n");
}

/** Long-press on a book: its pill colour and removal. */
function BookSheet({
  book,
  look,
  pills,
  recent,
  openAt,
  onClose,
  onRemove,
  onOpen,
}: {
  book: LibraryBook | null;
  look: LibraryLook;
  pills: boolean;
  recent: readonly string[];
  /** Where a tap opens books (C7), so the sheet offers the other place. */
  openAt: string;
  onClose: () => void;
  onRemove: (book: LibraryBook) => void;
  onOpen: (book: LibraryBook, at: "bookmark" | "last") => void;
}) {
  const strings = t().library;
  const c = useChrome();
  const [picking, setPicking] = useState(false);
  // While the picker is dragged, the sheet holds still under the finger.
  const [dragging, setDragging] = useState(false);
  if (!book) return null;
  const onRemoveMark = (target: LibraryBook) =>
    confirm({
      title: strings.removeMarkTitle,
      body: strings.removeMarkBody(target.title),
      buttons: [
        { text: strings.cancel, style: "cancel" },
        { text: strings.removeMarkConfirm, style: "destructive", onPress: () => void saveReadingMark(target.id, null) },
      ],
    });
  const chosen = look.bookColors[book.id] ?? null;
  const cover = look.coverColors[book.id] ?? null;
  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <Pressable style={[styles.scrim, { backgroundColor: c.shade }]} onPress={onClose} accessibilityLabel={strings.cancel}>
        <Pressable style={[styles.sheet, { backgroundColor: c.sheet }]} onPress={() => {}}>
          {/* The full picker makes the sheet tall: on a short screen or in landscape it scrolls (Codex review of PR #22). */}
          <ScrollView contentContainerStyle={styles.sheetContent} keyboardShouldPersistTaps="handled" scrollEnabled={!dragging}>
          <Text style={[styles.sheetTitle, { color: c.sheetInk }]} numberOfLines={2}>
            {book.title}
          </Text>
          {pills ? (
            <>
              <Text style={[styles.sheetLabel, { color: c.sheetMuted }]}>{strings.colour}</Text>
              <View style={styles.swatches}>
                <Pressable
                  onPress={() => void saveBookColor(book.id, null)}
                  accessibilityRole="button"
                  accessibilityLabel={strings.coverColour}
                  accessibilityState={{ selected: chosen === null }}
                  style={[
                    styles.swatch,
                    styles.coverSwatch,
                    { backgroundColor: cover ?? c.pillDefault, borderColor: c.line },
                    chosen === null && [styles.swatchOn, { borderColor: c.accent }],
                  ]}
                >
                  <Text style={[styles.swatchText, { color: textOn(cover ?? c.pillDefault) }]}>{strings.coverShort}</Text>
                </Pressable>
                {PALETTE.map((color) => (
                  <Pressable
                    key={color}
                    onPress={() => void saveBookColor(book.id, color)}
                    accessibilityRole="button"
                    accessibilityLabel={color}
                    accessibilityState={{ selected: chosen === color }}
                    style={[styles.swatch, { backgroundColor: color, borderColor: c.line }, chosen === color && [styles.swatchOn, { borderColor: c.accent }]]}
                  />
                ))}
                {/* Any colour (C6b): the full picker, the swatches above stay as quick picks. */}
                <Pressable
                  onPress={() => setPicking(!picking)}
                  accessibilityRole="button"
                  accessibilityLabel={strings.moreColours}
                  accessibilityState={{ expanded: picking, selected: chosen !== null && !PALETTE.includes(chosen) }}
                  style={[
                    styles.swatch,
                    styles.coverSwatch,
                    { backgroundColor: chosen !== null && !PALETTE.includes(chosen) ? chosen : c.control, borderColor: c.line },
                    chosen !== null && !PALETTE.includes(chosen) && [styles.swatchOn, { borderColor: c.accent }],
                  ]}
                >
                  <Text style={[styles.swatchText, { color: chosen !== null && !PALETTE.includes(chosen) ? textOn(chosen) : c.controlInk }]}>{strings.moreShort}</Text>
                </Pressable>
              </View>
              {picking ? (
                <ColorPicker
                  value={chosen ?? cover ?? c.pillDefault.slice(0, 7)}
                  onChange={(hex) => void saveBookColor(book.id, hex.slice(0, 7))}
                  onPicked={(hex) => void rememberColour(hex.slice(0, 7))}
                  alpha={false}
                  swatches={recent}
                  label={strings.colour}
                  squareHeight={120}
                  onActive={setDragging}
                />
              ) : null}
            </>
          ) : (
            <Text style={[styles.sheetHint, { color: c.sheetMuted }]}>{strings.colourNeedsPills}</Text>
          )}
          {book.readingMark ? (
            // The reading bookmark (C7): opening there is always an explicit choice, unless the reader made it the default.
            <>
              <Pressable onPress={() => onOpen(book, openAt === "bookmark" ? "last" : "bookmark")} accessibilityRole="button" style={styles.sheetRow}>
                <Text style={[styles.sheetDone, { color: c.accent }]}>{openAt === "bookmark" ? strings.openAtLastRead : strings.openAtMark}</Text>
                {openAt !== "bookmark" && (book.readingMark.chapter || book.readingMark.excerpt) ? (
                  <Text style={[styles.sheetHint, { color: c.sheetMuted }]} numberOfLines={2}>
                    {[book.readingMark.chapter, book.readingMark.excerpt ? `“${book.readingMark.excerpt}”` : null].filter(Boolean).join("  ·  ")}
                  </Text>
                ) : null}
              </Pressable>
              <Pressable onPress={() => onRemoveMark(book)} accessibilityRole="button" style={styles.sheetRow}>
                <Text style={[styles.sheetDone, { color: c.sheetInk }]}>{strings.removeMark}</Text>
              </Pressable>
            </>
          ) : null}
          <Pressable onPress={() => onRemove(book)} accessibilityRole="button" style={styles.sheetRow}>
            <Text style={[styles.removeText, { color: c.danger }]}>{strings.removeBook}</Text>
          </Pressable>
          <Pressable onPress={onClose} accessibilityRole="button" style={styles.sheetRow}>
            <Text style={[styles.sheetDone, { color: c.accent }]}>{strings.done}</Text>
          </Pressable>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

export default function LibraryScreen() {
  const strings = t().library;
  const c = useChrome();
  const router = useRouter();
  const library = useLibrary();
  const [check] = useState(() => launchCheck());
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sheetFor, setSheetFor] = useState<string | null>(null);
  // Imports run one batch at a time, whether picked, shared in, or queued over adb.
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const runImport = useCallback(
    (files: IncomingBook[], source: ImportSource): Promise<ImportSummary[]> => {
      const run = queue.current.then(async () => {
        setBusy(true);
        try {
          const results = await importFiles(files);
          for (const result of results) {
            appendNote(JSON.stringify({ source: "library", phase: source, name: result.name, outcome: result.outcome }));
          }
          return results;
        } finally {
          setBusy(false);
        }
      });
      queue.current = run.catch(() => undefined);
      return run;
    },
    [],
  );

  useEffect(() => {
    if (check) return;
    void loadLibrary().then(() => {
      setReady(true);
      void measureMissingCovers();
    });
  }, [check]);

  // Books another app handed over ("Open with Quire", "Share"): at launch, and while running.
  // One book opens straight away, as a file manager's "Open with" expects. More go to the shelf.
  useEffect(() => {
    if (check) return;
    async function receive() {
      const files = takeIncomingBooks();
      if (files.length === 0) return;
      const results = await runImport(files, "incoming");
      const opened = results.length === 1 ? results[0].outcome : null;
      if (opened && (opened.kind === "added" || opened.kind === "duplicate")) {
        router.push({ pathname: "/reader/[id]", params: { id: opened.facts.id } });
        return;
      }
      const onlyAdded = results.every((result) => result.outcome.kind === "added");
      if (!onlyAdded || results.length > 1) confirm({ title: strings.summaryTitle, body: summarize(results), buttons: [{ text: strings.ok }] });
    }
    void receive();
    const stop = onIncomingBooks(() => void receive());
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void receive();
    });
    return () => {
      stop();
      subscription.remove();
    };
  }, [check, runImport, router, strings]);

  // Debug builds only: books the host queued over adb are imported on launch and on return.
  useEffect(() => {
    if (check || !__DEV__) return;
    function drain() {
      const uris = takePendingImports();
      if (uris.length === 0) return;
      void runImport(
        uris.map((uri) => ({ uri, name: uri.split("/").pop() ?? null })),
        "import",
      );
    }
    drain();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") drain();
    });
    return () => subscription.remove();
  }, [check, runImport]);

  // A launch that names a device check goes to the harness, as M1a did.
  if (check) return <Redirect href="/checks" />;

  async function pick() {
    if (busy) return;
    const picked = await getDocumentAsync({
      type: ["application/epub+zip", "application/octet-stream", "*/*"],
      multiple: true,
      copyToCacheDirectory: false,
    });
    if (picked.canceled || picked.assets.length === 0) return;
    const results = await runImport(
      picked.assets.map((asset) => ({ uri: asset.uri, name: asset.name ?? null })),
      "pick",
    );
    const onlyAdded = results.every((result) => result.outcome.kind === "added");
    if (!onlyAdded || results.length > 1) confirm({ title: strings.summaryTitle, body: summarize(results), buttons: [{ text: strings.ok }] });
  }

  function confirmRemove(book: LibraryBook) {
    setSheetFor(null);
    confirm({
      title: strings.deleteTitle,
      body: strings.deleteBody(book.title),
      buttons: [
        { text: strings.cancel, style: "cancel" },
        { text: strings.deleteConfirm, style: "destructive", onPress: () => void removeFromLibrary(book.id) },
      ],
    });
  }

  const books = sortedBooks(library);
  const look = library.look;
  const settings = resolvedFor(library.custom, null);
  const shelf = shelfOf(settings);
  // Text straight on the library's own background takes black or white by contrast with it (C6b): the welcome, loading and footer lines alike.
  const screenInk = shelf.background ? textOn(shelf.background) : c.appInk;
  const editions = editionLabels(books, look);
  const sheetBook = sheetFor ? (books.find((book) => book.id === sheetFor) ?? null) : null;
  return (
    <View style={[styles.screen, { backgroundColor: shelf.background ?? c.background }]}>
      <Stack.Screen
        options={{
          title: strings.title,
          headerRight: () => (
            <View style={styles.headerButtons}>
              <Pressable onPress={() => router.push("/settings")} accessibilityRole="button" hitSlop={12}>
                <Text style={[styles.importButton, { color: c.accent }]}>{strings.settings}</Text>
              </Pressable>
              <Pressable onPress={pick} disabled={busy} accessibilityRole="button" hitSlop={12}>
                <Text style={[styles.importButton, { color: c.accent }, busy && styles.disabled]}>{busy ? strings.importing : strings.import}</Text>
              </Pressable>
            </View>
          ),
        }}
      />
      {!ready ? (
        <View style={styles.center}>
          <ActivityIndicator color={screenInk} />
          <Text style={[styles.hint, { color: screenInk }]}>{strings.loading}</Text>
        </View>
      ) : books.length === 0 ? (
        <View style={styles.center}>
          <Text style={[styles.welcome, { color: screenInk }]}>{strings.welcomeTitle}</Text>
          <Text style={[styles.hint, { color: screenInk }]}>{strings.empty}</Text>
          <Pressable
            onPress={pick}
            disabled={busy}
            accessibilityRole="button"
            style={({ pressed }) => [styles.addButton, { backgroundColor: c.controlOn }, (pressed || busy) && styles.pressed]}
          >
            <Text style={[styles.addButtonText, { color: c.controlOnInk }]}>{strings.addBooks}</Text>
          </Pressable>
          <Text style={[styles.small, { color: screenInk }]}>{strings.openWithHint}</Text>
        </View>
      ) : (
        <FlatList
          data={books}
          keyExtractor={(book) => book.id}
          contentContainerStyle={shelf.pills ? [styles.pillList, { gap: shelf.gap }] : null}
          renderItem={({ item }) => (
            <BookRow
              book={item}
              look={look}
              shelf={shelf}
              edition={editions.get(item.id) ?? null}
              onOpen={() => router.push({ pathname: "/reader/[id]", params: { id: item.id } })}
              onLongPress={() => setSheetFor(item.id)}
            />
          )}
          ListFooterComponent={<Text style={[styles.footer, { color: screenInk }]}>{strings.removeHint}</Text>}
        />
      )}
      <BookSheet
        book={sheetBook}
        look={look}
        pills={shelf.pills}
        recent={library.custom.recentColours}
        openAt={settings["bookmark.openAt"]}
        onClose={() => setSheetFor(null)}
        onRemove={confirmRemove}
        onOpen={(book, at) => {
          setSheetFor(null);
          router.push({ pathname: "/reader/[id]", params: { id: book.id, at } });
        }}
      />
      {busy ? (
        <View style={[styles.busy, { backgroundColor: c.shade }]} pointerEvents="none">
          <ActivityIndicator size="large" color={c.ink} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 12 },
  hint: { fontSize: 16, textAlign: "center", opacity: 0.7, lineHeight: 22 },
  welcome: { fontSize: 22, fontWeight: "700", textAlign: "center" },
  small: { fontSize: 13, textAlign: "center", opacity: 0.55, lineHeight: 18, maxWidth: 320 },
  addButton: { paddingHorizontal: 28, paddingVertical: 14, borderRadius: 24, marginVertical: 8 },
  addButtonText: { fontSize: 17, fontWeight: "600" },
  footer: { fontSize: 13, textAlign: "center", opacity: 0.5, padding: 20 },
  line: {
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  pillList: { padding: 12 },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderRadius: 28,
    minHeight: 56,
  },
  pressed: { opacity: 0.6 },
  cover: { width: 40, height: 60, borderRadius: 6 },
  meta: { flex: 1, justifyContent: "center", gap: 3 },
  title: { fontSize: 17, fontWeight: "600" },
  detail: { fontSize: 13, opacity: 0.7 },
  scrim: { flex: 1, justifyContent: "flex-end" },
  sheet: { borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: "90%" },
  sheetContent: { padding: 20, paddingBottom: 32, gap: 12 },
  sheetTitle: { fontSize: 18, fontWeight: "700" },
  sheetLabel: { fontSize: 13, fontWeight: "600", textTransform: "uppercase", opacity: 0.6 },
  sheetHint: { fontSize: 14, opacity: 0.7 },
  swatches: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  swatch: { width: 40, height: 40, borderRadius: 20, borderWidth: 1 },
  coverSwatch: { width: 64, alignItems: "center", justifyContent: "center" },
  swatchText: { fontSize: 12, fontWeight: "600" },
  swatchOn: { borderWidth: 3 },
  sheetRow: { minHeight: 48, justifyContent: "center" },
  removeText: { fontSize: 16, fontWeight: "600" },
  sheetDone: { fontSize: 16, fontWeight: "600" },
  headerButtons: { flexDirection: "row", gap: 8 },
  importButton: { fontSize: 16, fontWeight: "600", paddingHorizontal: 8 },
  disabled: { opacity: 0.5 },
  busy: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
});
