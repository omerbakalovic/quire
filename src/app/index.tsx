import { getDocumentAsync } from "expo-document-picker";
import { Redirect, Stack, useFocusEffect, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, BackHandler, FlatList, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { bookCount, booksIn, childFolders, folderOf, pathTo, subtree, type Folder } from "@/domain/folders";
import { addGenre, groupByGenre, genresOf, removeGenre, renameGenre, resetGenres, type GenreGroup } from "@/domain/genres";
import { sortedBooks, type LibraryBook, type ShelfView } from "@/domain/library";
import { editionLabels, PALETTE, textOn, type LibraryLook } from "@/domain/library-look";
import { BookRow } from "@/library/BookRow";
import { ActionSheet, FolderPicker, GroupRow, mosaicCovers, NameDialog, pathLabel } from "@/library/Folders";
import { ColorPicker } from "@/look/ColorPicker";
import { resolvedFor } from "@/settings/customization";
import { shelfOf } from "@/settings/shelf";
import { t } from "@/i18n";
import { useChrome } from "@/reader/chrome";
import { confirm } from "@/ui/confirm";
import {
  addFolder,
  changeGenres,
  importFiles,
  loadLibrary,
  measureMissingCovers,
  moveBooksTo,
  moveFolderTo,
  removeFolder,
  renameFolderTo,
  saveSettings,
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
  folderPath,
  genres,
  ownGenres,
  onClose,
  onRemove,
  onOpen,
  onMove,
  onAddGenre,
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
  /** The book's folder as a path, or null when it is in none. */
  folderPath: string | null;
  onMove: (book: LibraryBook) => void;
  /** Its genres (L2), and whether they are the reader's own list rather than the book's subjects. */
  genres: string[];
  ownGenres: boolean;
  onAddGenre: (book: LibraryBook) => void;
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
          <Pressable onPress={() => onMove(book)} accessibilityRole="button" style={styles.sheetRow}>
            <Text style={[styles.sheetDone, { color: c.sheetInk }]}>{strings.moveToFolder}</Text>
            <Text style={[styles.sheetHint, { color: c.sheetMuted }]} numberOfLines={2}>
              {folderPath ? strings.inFolder(folderPath) : strings.notInFolder}
            </Text>
          </Pressable>
          <Text style={[styles.sheetLabel, { color: c.sheetMuted }]}>{strings.genres}</Text>
          <View style={styles.swatches}>
            {genres.map((genre) => (
              <Pressable
                key={genre}
                onPress={() => void changeGenres((l) => removeGenre(l, book.id, genre))}
                accessibilityRole="button"
                accessibilityLabel={strings.removeGenreLabel(genre)}
                style={[styles.genreChip, { borderColor: c.line, backgroundColor: c.control }]}
              >
                <Text style={[styles.genreText, { color: c.controlInk }]}>{`${genre}  ✕`}</Text>
              </Pressable>
            ))}
            <Pressable onPress={() => onAddGenre(book)} accessibilityRole="button" style={[styles.genreChip, { borderColor: c.accent }]}>
              <Text style={[styles.genreText, { color: c.accent }]}>{`+ ${strings.addGenre}`}</Text>
            </Pressable>
          </View>
          {!ownGenres && genres.length > 0 ? <Text style={[styles.sheetHint, { color: c.sheetMuted }]}>{strings.genresFromBook}</Text> : null}
          {ownGenres && book.subjects.length > 0 ? (
            <Pressable onPress={() => void changeGenres((l) => resetGenres(l, book.id))} accessibilityRole="button" style={styles.sheetRow}>
              <Text style={[styles.sheetDone, { color: c.sheetInk }]}>{strings.genresReset}</Text>
            </Pressable>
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
  // Folders (L1): the folder on screen (null = top level), the flat "All books" view, and the open dialogs.
  const [openFolder, setOpenFolder] = useState<string | null>(null);
  const [folderSheetFor, setFolderSheetFor] = useState<string | null>(null);
  // Genres (L2): the genre on screen, by its case-folded name ("" = No genre), and the genre long-press sheet.
  const [openGenre, setOpenGenre] = useState<string | null>(null);
  const [genreSheetFor, setGenreSheetFor] = useState<string | null>(null);
  const [naming, setNaming] = useState<
    | { kind: "new"; parentId: string | null }
    | { kind: "rename"; folder: Folder }
    | { kind: "genre-add"; bookId: string }
    | { kind: "genre-rename"; genre: string }
    | null
  >(null);
  const insets = useSafeAreaInsets();
  const [moving, setMoving] = useState<{ kind: "book"; book: LibraryBook } | { kind: "folder"; folder: Folder } | null>(null);
  // Imports run one batch at a time, whether picked, shared in, or queued over adb.
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const runImport = useCallback(
    (files: IncomingBook[], source: ImportSource, folderId: string | null = null): Promise<ImportSummary[]> => {
      const run = queue.current.then(async () => {
        setBusy(true);
        try {
          const results = await importFiles(files, folderId);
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

  // Folders (L1): a folder that was deleted or never existed shows the top level.
  const folders = library.folders;
  // The shelf view is remembered (L2). "folders" with no folders is the plain shelf of before.
  const view: ShelfView = library.settings.shelfView;
  const setView = (next: ShelfView) => void saveSettings({ shelfView: next });
  const useFolders = folders.length > 0 && view === "folders";
  const useGenres = view === "genres";
  const here = useFolders && folderOf(folders, openFolder) ? openFolder : null;
  const allBooks = sortedBooks(library);
  const groups = useGenres ? groupByGenre(allBooks) : [];
  const genreHere = useGenres ? (groups.find((g) => (g.genre?.toLocaleLowerCase() ?? "") === openGenre) ?? null) : null;

  // Back inside a folder goes up a level; at the top level it leaves as before.
  // Only while the shelf is in front: a book or Settings pushed over it keeps its own Back (Codex review of PR #28).
  useFocusEffect(
    useCallback(() => {
      if (here === null && genreHere === null) return;
      const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
        if (genreHere) setOpenGenre(null);
        else setOpenFolder(folderOf(folders, here)?.parentId ?? null);
        return true;
      });
      return () => subscription.remove();
    }, [here, genreHere, folders]),
  );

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
      // Books picked inside a folder go into it.
      here,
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

  const books = allBooks;
  const look = library.look;
  const settings = resolvedFor(library.custom, null);
  const shelf = shelfOf(settings);
  // Text straight on the library's own background takes black or white by contrast with it (C6b): the welcome, loading and footer lines alike.
  const screenInk = shelf.background ? textOn(shelf.background) : c.appInk;
  // Folder links on a library background of its own take its ink, not the theme's accent (run 54: 1.97:1 on cream).
  const linkInk = shelf.background ? screenInk : c.accent;
  const editions = editionLabels(books, look);
  const sheetBook = sheetFor ? (books.find((book) => book.id === sheetFor) ?? null) : null;
  const sheetFolder = folderOf(folders, folderSheetFor);
  type Item = { kind: "folder"; folder: Folder } | { kind: "genre"; group: GenreGroup } | { kind: "book"; book: LibraryBook };
  const items: Item[] = useGenres
    ? genreHere
      ? genreHere.books.map((book): Item => ({ kind: "book", book }))
      : groups.map((group): Item => ({ kind: "genre", group }))
    : useFolders
      ? [
          ...childFolders(folders, here).map((folder): Item => ({ kind: "folder", folder })),
          ...booksIn(books, here).map((book): Item => ({ kind: "book", book })),
        ]
      : books.map((book): Item => ({ kind: "book", book }));
  const hasGenres = books.some((book) => genresOf(book).length > 0);
  const showBar = folders.length > 0 || view !== "folders";
  // The other views the bar offers: Folders only when there are some, Genres only when a book has one or genres are on.
  const otherViews = (["folders", "all", "genres"] as const).filter(
    (v) => v !== view && (v !== "folders" || folders.length > 0) && (v !== "genres" || hasGenres),
  );
  const viewName = (v: ShelfView) => (v === "folders" ? strings.folders : v === "genres" ? strings.genres : strings.allBooks);
  const sheetGenre = genreSheetFor !== null ? (groups.find((g) => g.genre?.toLocaleLowerCase() === genreSheetFor)?.genre ?? null) : null;
  const crumbs = pathTo(folders, here);

  function confirmDeleteFolder(folder: Folder) {
    setFolderSheetFor(null);
    const count = bookCount(library, folder.id);
    confirm({
      title: strings.deleteFolderTitle(folder.name),
      body: count === 0 ? strings.deleteFolderEmpty : strings.deleteFolderBody(count),
      buttons:
        count === 0
          ? [
              { text: strings.cancel, style: "cancel" },
              { text: strings.deleteFolderConfirm, style: "destructive", onPress: () => void removeFolder(folder.id, "keep") },
            ]
          : [
              { text: strings.cancel, style: "cancel" },
              { text: strings.deleteKeep, onPress: () => void removeFolder(folder.id, "keep") },
              { text: strings.deleteAll(count), style: "destructive", onPress: () => void removeFolder(folder.id, "delete") },
            ],
    });
  }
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
      ) : books.length === 0 && folders.length === 0 ? (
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
          data={items}
          keyExtractor={(item) =>
            item.kind === "folder" ? `folder:${item.folder.id}` : item.kind === "genre" ? `genre:${item.group.genre?.toLocaleLowerCase() ?? ""}` : item.book.id
          }
          contentContainerStyle={shelf.pills ? [styles.pillList, { gap: shelf.gap }] : null}
          ListHeaderComponent={
            showBar ? (
              <View style={[styles.folderBar, shelf.pills ? null : styles.folderBarLines]}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.crumbs} contentContainerStyle={styles.crumbsContent}>
                  {(useFolders
                    ? [null, ...crumbs].map((folder) => ({ key: folder?.id ?? "top", name: folder ? folder.name : strings.topLevel, go: () => setOpenFolder(folder?.id ?? null) }))
                    : useGenres
                      ? [
                          { key: "genres", name: strings.genres, go: () => setOpenGenre(null) },
                          ...(genreHere ? [{ key: `g:${openGenre}`, name: genreHere.genre ?? strings.noGenre, go: () => {} }] : []),
                        ]
                      : [{ key: "all", name: strings.allBooks, go: () => {} }]
                  ).map((crumb, index, all) => {
                    const last = index === all.length - 1;
                    return (
                      // The key changes with the state, so a crumb that turns into a link redraws with its underline (run 55).
                      <View key={`${crumb.key}:${last ? "here" : "link"}`} style={styles.crumb}>
                        {index > 0 ? <Text style={[styles.crumbText, { color: screenInk, opacity: 0.5 }]}>›</Text> : null}
                        <Pressable onPress={crumb.go} disabled={last} accessibilityRole="button" accessibilityState={{ selected: last }} hitSlop={8}>
                          <Text
                            style={[styles.crumbText, { color: last ? screenInk : linkInk }, !last && shelf.background ? styles.linkLine : null, last && styles.crumbHere]}
                            numberOfLines={1}
                          >
                            {crumb.name}
                          </Text>
                        </Pressable>
                      </View>
                    );
                  })}
                </ScrollView>
                {otherViews.map((v) => (
                  <Pressable key={v} onPress={() => setView(v)} accessibilityRole="button" hitSlop={8}>
                    <Text style={[styles.crumbText, { color: linkInk }, shelf.background ? styles.linkLine : null]}>{viewName(v)}</Text>
                  </Pressable>
                ))}
              </View>
            ) : undefined
          }
          ListEmptyComponent={<Text style={[styles.hint, styles.emptyFolder, { color: screenInk }]}>{useGenres ? strings.noGenresYet : strings.emptyFolder}</Text>}
          renderItem={({ item }) =>
            item.kind === "genre" ? (
              <GroupRow
                kind="genre"
                name={item.group.genre ?? strings.noGenre}
                books={item.group.books.length}
                folders={0}
                covers={shelf.showCovers ? item.group.books.flatMap((b) => (b.coverUri ? [b.coverUri] : [])).slice(0, 4) : []}
                shelf={shelf}
                onOpen={() => setOpenGenre(item.group.genre?.toLocaleLowerCase() ?? "")}
                onLongPress={() => (item.group.genre ? setGenreSheetFor(item.group.genre.toLocaleLowerCase()) : undefined)}
              />
            ) : item.kind === "folder" ? (
              <GroupRow
                kind="folder"
                name={item.folder.name}
                books={bookCount(library, item.folder.id)}
                folders={childFolders(folders, item.folder.id).length}
                covers={shelf.showCovers ? mosaicCovers(books, subtree(folders, item.folder.id)) : []}
                shelf={shelf}
                onOpen={() => setOpenFolder(item.folder.id)}
                onLongPress={() => setFolderSheetFor(item.folder.id)}
              />
            ) : (
              <BookRow
                book={item.book}
                look={look}
                shelf={shelf}
                edition={editions.get(item.book.id) ?? null}
                onOpen={() => router.push({ pathname: "/reader/[id]", params: { id: item.book.id } })}
                onLongPress={() => setSheetFor(item.book.id)}
              />
            )
          }
          ListFooterComponent={
            <View style={[styles.footerBox, { paddingBottom: insets.bottom }]}>
              {/* With no folders yet the shelf stays as it was: the first folder is made from a book's sheet. */}
              {useFolders ? (
                <Pressable onPress={() => setNaming({ kind: "new", parentId: here })} accessibilityRole="button" hitSlop={8}>
                  <Text style={[styles.newFolder, { color: linkInk }, shelf.background ? styles.linkLine : null]}>{`+ ${strings.newFolder}`}</Text>
                </Pressable>
              ) : null}
              <Text style={[styles.footer, { color: screenInk }]}>{strings.removeHint}</Text>
              {useFolders ? <Text style={[styles.footer, styles.footerTight, { color: screenInk }]}>{strings.foldersHint}</Text> : null}
              {useGenres && !genreHere ? (
                <Text style={[styles.footer, styles.footerTight, { color: screenInk }]}>{hasGenres ? strings.genresHint : strings.noGenresYet}</Text>
              ) : null}
            </View>
          }
        />
      )}
      <BookSheet
        book={sheetBook}
        look={look}
        pills={shelf.pills}
        recent={library.custom.recentColours}
        openAt={settings["bookmark.openAt"]}
        folderPath={sheetBook?.folderId ? pathLabel(pathTo(folders, sheetBook.folderId)) : null}
        onMove={(book) => {
          setSheetFor(null);
          setMoving({ kind: "book", book });
        }}
        genres={sheetBook ? genresOf(sheetBook) : []}
        ownGenres={sheetBook?.genres !== null && sheetBook?.genres !== undefined}
        onAddGenre={(book) => setNaming({ kind: "genre-add", bookId: book.id })}
        onClose={() => setSheetFor(null)}
        onRemove={confirmRemove}
        onOpen={(book, at) => {
          setSheetFor(null);
          router.push({ pathname: "/reader/[id]", params: { id: book.id, at } });
        }}
      />
      {sheetFolder ? (
        <ActionSheet
          title={sheetFolder.name}
          hint={strings.inFolder(pathLabel(pathTo(folders, sheetFolder.parentId)))}
          actions={[
            {
              label: strings.renameFolder,
              onPress: () => {
                setFolderSheetFor(null);
                setNaming({ kind: "rename", folder: sheetFolder });
              },
            },
            {
              label: strings.moveFolder,
              onPress: () => {
                setFolderSheetFor(null);
                setMoving({ kind: "folder", folder: sheetFolder });
              },
            },
            { label: strings.deleteFolder, danger: true, onPress: () => confirmDeleteFolder(sheetFolder) },
          ]}
          onClose={() => setFolderSheetFor(null)}
        />
      ) : null}
      {sheetGenre ? (
        <ActionSheet
          title={sheetGenre}
          hint={null}
          actions={[
            {
              label: strings.renameGenre,
              onPress: () => {
                setGenreSheetFor(null);
                setNaming({ kind: "genre-rename", genre: sheetGenre });
              },
            },
            {
              label: strings.removeGenreEverywhere,
              danger: true,
              onPress: () => {
                setGenreSheetFor(null);
                const count = groups.find((g) => g.genre === sheetGenre)?.books.length ?? 0;
                confirm({
                  title: strings.removeGenreTitle(sheetGenre),
                  body: strings.removeGenreBody(count),
                  buttons: [
                    { text: strings.cancel, style: "cancel" },
                    { text: strings.deleteFolderConfirm, style: "destructive", onPress: () => void changeGenres((l) => renameGenre(l, sheetGenre, "")) },
                  ],
                });
              },
            },
          ]}
          onClose={() => setGenreSheetFor(null)}
        />
      ) : null}
      {naming?.kind === "new" || naming?.kind === "rename" ? (
        <NameDialog
          title={
            naming.kind === "rename"
              ? strings.renameFolder
              : naming.parentId
                ? strings.newFolderIn(folderOf(folders, naming.parentId)?.name ?? "")
                : strings.newFolder
          }
          initial={naming.kind === "rename" ? naming.folder.name : ""}
          action={naming.kind === "rename" ? strings.rename : strings.create}
          onSubmit={async (name) => {
            if (naming.kind === "rename") {
              const why = await renameFolderTo(naming.folder.id, name);
              return why ? strings.refused[why] : null;
            }
            const made = await addFolder(naming.parentId, name);
            return "refused" in made ? strings.refused[made.refused] : null;
          }}
          onClose={() => setNaming(null)}
        />
      ) : null}
      {naming?.kind === "genre-add" || naming?.kind === "genre-rename" ? (
        <NameDialog
          title={naming.kind === "genre-add" ? strings.addGenre : strings.renameGenreTitle(naming.genre)}
          initial={naming.kind === "genre-rename" ? naming.genre : ""}
          action={naming.kind === "genre-add" ? strings.addGenre : strings.rename}
          label={strings.genreName}
          onSubmit={async (name) => {
            if (!name.trim()) return strings.genreNeedsName;
            if (naming.kind === "genre-add") await changeGenres((l) => addGenre(l, naming.bookId, name));
            else {
              await changeGenres((l) => renameGenre(l, naming.genre, name));
              // The open genre follows its new name.
              if (openGenre === naming.genre.toLocaleLowerCase()) setOpenGenre(name.trim().toLocaleLowerCase());
            }
            return null;
          }}
          onClose={() => setNaming(null)}
        />
      ) : null}
      {moving ? (
        <FolderPicker
          title={strings.moveTitle(moving.kind === "book" ? moving.book.title : moving.folder.name)}
          folders={folders}
          current={moving.kind === "book" ? moving.book.folderId : moving.folder.parentId}
          excluded={moving.kind === "folder" ? subtree(folders, moving.folder.id) : new Set()}
          newParent={moving.kind === "folder" ? moving.folder.parentId : here}
          onPick={(id) => (moving.kind === "book" ? moveBooksTo([moving.book.id], id) : moveFolderTo(moving.folder.id, id))}
          onNew={async (parentId, name) => {
            const made = await addFolder(parentId, name);
            if ("refused" in made) return made.refused;
            const why = moving.kind === "book" ? await moveBooksTo([moving.book.id], made.id) : await moveFolderTo(moving.folder.id, made.id);
            if (!why) setMoving(null);
            return why;
          }}
          onClose={() => setMoving(null)}
        />
      ) : null}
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
  footerBox: { alignItems: "center" },
  footerTight: { paddingTop: 0 },
  newFolder: { fontSize: 15, fontWeight: "600", paddingTop: 16 },
  emptyFolder: { padding: 32 },
  folderBar: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 36 },
  folderBarLines: { paddingHorizontal: 20, paddingTop: 8 },
  crumbs: { flex: 1 },
  crumbsContent: { alignItems: "center" },
  crumb: { flexDirection: "row", alignItems: "center", gap: 6, marginRight: 6 },
  crumbText: { fontSize: 15, fontWeight: "500" },
  crumbHere: { fontWeight: "700" },
  genreChip: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8, minHeight: 36, justifyContent: "center" },
  genreText: { fontSize: 14 },
  linkLine: { textDecorationLine: "underline" },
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
