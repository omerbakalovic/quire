import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Image, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";

import { childFolders, type Folder, type FolderRefusal } from "@/domain/folders";
import type { LibraryBook } from "@/domain/library";
import { textOn } from "@/domain/library-look";
import { t } from "@/i18n";
import { useChrome } from "@/reader/chrome";
import { shelfInk, type Shelf } from "@/settings/shelf";

/**
 * Library folders, L1 (docs/library-folders.md): the folder row on the
 * shelf, the name dialog, the folder sheet and the folder picker.
 */

type RowProps = {
  /** A folder (with the folder glyph) or a genre. */
  kind: "folder" | "genre";
  name: string;
  /** Books inside, subfolders' included. */
  books: number;
  folders: number;
  /** Up to four covers for the mosaic, shown only when the shelf shows covers. */
  covers: string[];
  shelf: Shelf;
  onOpen: () => void;
  onLongPress: () => void;
};

/** A folder on the shelf, drawn like a book row (a line or a pill) so the shelf stays one look. */
export function GroupRow({ kind, name, books, folders, covers, shelf, onOpen, onLongPress }: RowProps) {
  const strings = t().library;
  const c = useChrome();
  // A folder pill takes the theme's pill colour: folders have no cover to take a colour from.
  const background = shelf.pills ? (shelf.colour === "single" ? shelf.single : c.pillDefault) : null;
  const ink = background ? shelfInk(shelf, textOn(background)) : shelf.background ? textOn(shelf.background) : c.appInk;
  const detail = [folders > 0 ? strings.folderCount(folders) : null, strings.bookCount(books)].filter(Boolean).join("  ·  ");
  const mosaic = shelf.pills && shelf.showCovers;
  const tile = mosaic ? { width: shelf.cover.width / 2 - 1, height: shelf.cover.height / 2 - 1 } : null;
  return (
    <Pressable
      style={({ pressed }) => [
        shelf.pills
          ? [
              styles.pill,
              {
                paddingHorizontal: shelf.padding.horizontal,
                paddingVertical: shelf.padding.vertical,
                borderRadius: shelf.radius,
                flexDirection: shelf.cover.side === "end" ? "row-reverse" : "row",
              },
            ]
          : [styles.line, { borderBottomColor: c.divider }],
        background ? { backgroundColor: background } : null,
        pressed && styles.pressed,
      ]}
      onPress={onOpen}
      onLongPress={onLongPress}
      accessibilityRole="button"
      accessibilityLabel={kind === "folder" ? strings.folderLabel(name, detail) : strings.genreLabel(name, detail)}
      accessibilityHint={kind === "folder" ? strings.folderHint : strings.genreHint}
    >
      {mosaic && tile ? (
        <View style={[styles.mosaic, { width: shelf.cover.width, height: shelf.cover.height, backgroundColor: c.divider }]}>
          {[0, 1, 2, 3].map((index) =>
            covers[index] ? (
              <Image key={index} source={{ uri: covers[index] }} style={tile} resizeMode="cover" />
            ) : (
              <View key={index} style={[tile, { backgroundColor: c.line, opacity: 0.4 }]} />
            ),
          )}
        </View>
      ) : null}
      <View style={styles.meta}>
        <View style={styles.titleRow}>
          {/* A drawn folder tab, so a folder reads as one without an icon font. A genre has none. */}
          {kind === "folder" ? (
            <View style={[styles.glyph, { borderColor: ink }]}>
              <View style={[styles.glyphTab, { backgroundColor: ink }]} />
            </View>
          ) : null}
          <Text
            style={[styles.title, { color: ink, fontSize: shelf.title.size, fontWeight: shelf.title.weight, fontFamily: shelf.title.family }]}
            numberOfLines={shelf.title.lines}
          >
            {name}
          </Text>
        </View>
        <Text style={[styles.detail, { color: ink, fontSize: shelf.detailSize }]} numberOfLines={1}>
          {detail}
        </Text>
      </View>
    </Pressable>
  );
}

/** A path of folders, top level first, as one line: "Library › Novels › Russian". */
export function pathLabel(path: readonly Folder[]): string {
  return [t().library.topLevel, ...path.map((f) => f.name)].join("  ›  ");
}

/** Asks for a name; `onSubmit` answers why a name was refused, as text to show, or null when it was taken. */
export function NameDialog({
  title,
  initial,
  action,
  label,
  onSubmit,
  onClose,
}: {
  title: string;
  initial: string;
  action: string;
  /** The box's placeholder and spoken label; a folder name by default. */
  label?: string;
  onSubmit: (name: string) => Promise<string | null>;
  onClose: () => void;
}) {
  const strings = t().library;
  const c = useChrome();
  const [name, setName] = useState(initial);
  const [refused, setRefused] = useState<string | null>(null);
  // autoFocus inside a Modal focuses the box without the keyboard on Android (run 54, 3 of 3): focus once the Modal is shown.
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const focus = () => {
    setTimeout(() => input.current?.focus(), 120);
  };
  const submit = async () => {
    const why = await onSubmit(name);
    if (why) setRefused(why);
    else onClose();
  };
  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose} onShow={focus} statusBarTranslucent navigationBarTranslucent>
      <Pressable style={[styles.shade, { backgroundColor: c.shade }]} onPress={onClose} accessibilityLabel={strings.cancel}>
        <Pressable style={[styles.card, { backgroundColor: c.sheet, borderColor: c.line }]} onPress={() => {}} accessibilityViewIsModal>
          <Text style={[styles.cardTitle, { color: c.sheetInk }]} accessibilityRole="header">
            {title}
          </Text>
          <TextInput
            ref={input}
            value={name}
            onChangeText={(text) => {
              setName(text);
              setRefused(null);
            }}
            placeholder={label ?? strings.folderName}
            placeholderTextColor={c.sheetMuted}
            accessibilityLabel={label ?? strings.folderName}
            maxLength={80}
            selectTextOnFocus
            onSubmitEditing={() => void submit()}
            returnKeyType="done"
            style={[styles.input, { color: c.sheetInk, borderColor: refused ? c.danger : c.line }]}
          />
          {refused ? <Text style={[styles.refused, { color: c.danger }]}>{refused}</Text> : null}
          <View style={styles.buttons}>
            <Pressable onPress={onClose} accessibilityRole="button" hitSlop={6} style={styles.button}>
              <Text style={[styles.buttonText, { color: c.sheetMuted }]}>{strings.cancel}</Text>
            </Pressable>
            <Pressable onPress={() => void submit()} accessibilityRole="button" hitSlop={6} style={styles.button}>
              <Text style={[styles.buttonText, { color: c.accent }]}>{action}</Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/** Long press on a folder or a genre: its actions as rows. */
export function ActionSheet({
  title,
  hint,
  actions,
  onClose,
}: {
  title: string;
  hint: string | null;
  actions: { label: string; danger?: boolean; onPress: () => void }[];
  onClose: () => void;
}) {
  const strings = t().library;
  const c = useChrome();
  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <Pressable style={[styles.scrim, { backgroundColor: c.shade }]} onPress={onClose} accessibilityLabel={strings.cancel}>
        <Pressable style={[styles.sheet, { backgroundColor: c.sheet }]} onPress={() => {}}>
          <Text style={[styles.sheetTitle, { color: c.sheetInk }]} numberOfLines={2}>
            {title}
          </Text>
          {hint ? (
            <Text style={[styles.sheetHint, { color: c.sheetMuted }]} numberOfLines={2}>
              {hint}
            </Text>
          ) : null}
          {actions.map((action) => (
            <Pressable key={action.label} onPress={action.onPress} accessibilityRole="button" style={styles.sheetRow}>
              <Text style={[styles.sheetAction, { color: action.danger ? c.danger : c.sheetInk }]}>{action.label}</Text>
            </Pressable>
          ))}
          <Pressable onPress={onClose} accessibilityRole="button" style={styles.sheetRow}>
            <Text style={[styles.sheetAction, { color: c.accent }]}>{strings.done}</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/**
 * Where to put a book or a folder: every folder as an indented tree, the top
 * level first. `current` is where it is now (marked, not a choice);
 * `excluded` folders (a folder and its own subfolders) are left out.
 * New folder makes one inside `newParent` and moves there at once.
 */
export function FolderPicker({
  title,
  folders,
  current,
  excluded,
  newParent,
  onPick,
  onNew,
  onClose,
}: {
  title: string;
  folders: readonly Folder[];
  current: string | null;
  excluded: ReadonlySet<string>;
  newParent: string | null;
  onPick: (folderId: string | null) => Promise<FolderRefusal | null>;
  onNew: (parentId: string | null, name: string) => Promise<FolderRefusal | null>;
  onClose: () => void;
}) {
  const strings = t().library;
  const c = useChrome();
  const [naming, setNaming] = useState(false);
  const [refused, setRefused] = useState<FolderRefusal | null>(null);
  useEffect(() => setRefused(null), [naming]);
  const rows: { folder: Folder | null; depth: number }[] = [{ folder: null, depth: 0 }];
  const walk = (parentId: string | null, depth: number) => {
    for (const folder of childFolders(folders, parentId)) {
      if (excluded.has(folder.id)) continue;
      rows.push({ folder, depth });
      walk(folder.id, depth + 1);
    }
  };
  walk(null, 1);
  const pick = async (id: string | null) => {
    const why = await onPick(id);
    if (why) setRefused(why);
    else onClose();
  };
  if (naming) {
    const parent = folders.find((f) => f.id === newParent);
    return (
      <NameDialog
        title={parent ? strings.newFolderIn(parent.name) : strings.newFolder}
        initial=""
        action={strings.create}
        onSubmit={async (name) => {
          const why = await onNew(newParent, name);
          return why ? strings.refused[why] : null;
        }}
        onClose={() => setNaming(false)}
      />
    );
  }
  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <Pressable style={[styles.scrim, { backgroundColor: c.shade }]} onPress={onClose} accessibilityLabel={strings.cancel}>
        <Pressable style={[styles.sheet, styles.pickerSheet, { backgroundColor: c.sheet }]} onPress={() => {}}>
          <Text style={[styles.sheetTitle, { color: c.sheetInk }]} numberOfLines={2}>
            {title}
          </Text>
          {refused ? <Text style={[styles.refused, { color: c.danger }]}>{strings.refused[refused]}</Text> : null}
          <ScrollView style={styles.pickerList}>
            {rows.map(({ folder, depth }) => {
              const id = folder?.id ?? null;
              const here = id === current;
              const name = folder ? folder.name : strings.topLevel;
              return (
                <Pressable
                  key={id ?? "top"}
                  onPress={() => (here ? onClose() : void pick(id))}
                  accessibilityRole="button"
                  accessibilityState={{ selected: here }}
                  style={({ pressed }) => [styles.sheetRow, { paddingLeft: depth * 18 }, pressed && styles.pressed]}
                >
                  <Text style={[styles.sheetAction, { color: here ? c.sheetMuted : c.sheetInk }]} numberOfLines={1}>
                    {here ? `${name}  ${strings.here}` : name}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
          <Pressable onPress={() => setNaming(true)} accessibilityRole="button" style={styles.sheetRow}>
            <Text style={[styles.sheetAction, { color: c.accent }]}>{`+ ${strings.newFolder}`}</Text>
          </Pressable>
          <Pressable onPress={onClose} accessibilityRole="button" style={styles.sheetRow}>
            <Text style={[styles.sheetAction, { color: c.sheetMuted }]}>{strings.cancel}</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/** Up to four covers from the books in a folder and its subfolders, for the mosaic. */
export function mosaicCovers(books: readonly LibraryBook[], inside: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (const book of books) {
    if (out.length === 4) break;
    if (book.coverUri && book.folderId !== null && inside.has(book.folderId)) out.push(book.coverUri);
  }
  return out;
}

const styles = StyleSheet.create({
  line: { paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  pill: { alignItems: "center", gap: 12, minHeight: 56 },
  pressed: { opacity: 0.6 },
  mosaic: { flexDirection: "row", flexWrap: "wrap", gap: 2, borderRadius: 6, overflow: "hidden" },
  meta: { flex: 1, justifyContent: "center", gap: 3 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  glyph: { width: 16, height: 12, borderWidth: 1.5, borderRadius: 2, opacity: 0.8 },
  glyphTab: { position: "absolute", top: -4, left: -1.5, width: 7, height: 4, borderTopLeftRadius: 2, borderTopRightRadius: 2 },
  title: { flexShrink: 1 },
  detail: { opacity: 0.7 },
  shade: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  card: { width: "100%", maxWidth: 420, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, padding: 20, gap: 12 },
  cardTitle: { fontSize: 18, fontWeight: "700" },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  refused: { fontSize: 14 },
  buttons: { flexDirection: "row", justifyContent: "flex-end", gap: 8 },
  button: { paddingHorizontal: 12, paddingVertical: 10 },
  buttonText: { fontSize: 16, fontWeight: "600" },
  scrim: { flex: 1, justifyContent: "flex-end" },
  sheet: { borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 32, gap: 4 },
  pickerSheet: { maxHeight: "80%" },
  pickerList: { flexGrow: 0 },
  sheetTitle: { fontSize: 18, fontWeight: "700", marginBottom: 4 },
  sheetHint: { fontSize: 14, opacity: 0.7, marginBottom: 4 },
  sheetRow: { minHeight: 48, justifyContent: "center" },
  sheetAction: { fontSize: 16, fontWeight: "600" },
});
