import { Image, Pressable, StyleSheet, Text, View } from "react-native";

import type { LibraryBook } from "@/domain/library";
import { textOn, type LibraryLook } from "@/domain/library-look";
import { t } from "@/i18n";
import { useChrome } from "@/reader/chrome";
import { shelfInk, shelfPillColour, type Shelf } from "@/settings/shelf";
import { Ribbon } from "@/ui/Ribbon";

type Props = {
  book: LibraryBook;
  look: LibraryLook;
  shelf: Shelf;
  edition: string | null;
  onOpen: () => void;
  onLongPress: () => void;
};

/**
 * One book on the shelf: a plain line, or a coloured pill (C6 sets its sizes,
 * cover, text and colour). The Library tab's preview draws its sample pills
 * with this same component, so what it shows is what the shelf shows.
 */
export function BookRow({ book, look, shelf, edition, onOpen, onLongPress }: Props) {
  const strings = t().library;
  const percent = book.fraction === null ? null : Math.round(book.fraction * 100);
  const author = book.authors.join(", ") || strings.unknownAuthor;
  const c = useChrome();
  const background = shelf.pills ? shelfPillColour(shelf, look.bookColors[book.id], look.coverColors[book.id], c.pillDefault) : null;
  // Plain lines on the library's own background take black or white by contrast with it (C6b).
  const inkStyle = { color: background ? shelfInk(shelf, textOn(background)) : shelf.background ? textOn(shelf.background) : c.appInk };
  // Long authors or a long edition label (a file name) are what get cut, never the progress
  // (emulator run 40; Codex review of PR #21: the edition can be 255 characters).
  const progress = shelf.showProgress ? (percent === null ? strings.notStarted : strings.percentRead(percent)) : null;
  const parts = [shelf.showAuthor ? author : null, edition].filter((part): part is string => Boolean(part));
  const detailStyle = [styles.detail, inkStyle, { fontSize: shelf.detailSize }];
  const titleStyle = { fontSize: shelf.title.size, fontWeight: shelf.title.weight, fontFamily: shelf.title.family };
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
      accessibilityLabel={book.readingMark ? `${book.title}, ${author}, ${strings.marked}` : `${book.title}, ${author}`}
      accessibilityHint={strings.longPressHint}
    >
      {shelf.pills && shelf.showCovers && book.coverUri ? (
        <Image
          source={{ uri: book.coverUri }}
          style={[styles.cover, { width: shelf.cover.width, height: shelf.cover.height, backgroundColor: c.divider }]}
          resizeMode="cover"
        />
      ) : null}
      <View style={styles.meta}>
        {book.readingMark ? (
          // A small ribbon when the book has a reading bookmark (C7). Books without one draw as before.
          <View style={styles.titleRow}>
            <Text style={[styles.title, styles.shrink, inkStyle, titleStyle]} numberOfLines={shelf.title.lines}>
              {book.title}
            </Text>
            <View style={[styles.ribbon, { marginTop: Math.round(shelf.title.size * 0.2) }]} accessible accessibilityLabel={strings.marked}>
              <Ribbon color={inkStyle.color} size={Math.round(shelf.title.size * 0.8)} />
            </View>
          </View>
        ) : (
          <Text style={[styles.title, inkStyle, titleStyle]} numberOfLines={shelf.title.lines}>
            {book.title}
          </Text>
        )}
        {parts.length > 0 || progress ? (
          <View style={styles.details}>
            {parts.map((part, index) => (
              <Text key={index} style={[detailStyle, styles.shrink]} numberOfLines={1}>
                {index > 0 ? `  ·  ${part}` : part}
              </Text>
            ))}
            {progress ? (
              <Text style={detailStyle} numberOfLines={1}>
                {parts.length > 0 ? `  ·  ${progress}` : progress}
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  line: {
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  pill: {
    alignItems: "center",
    gap: 12,
    minHeight: 56,
  },
  pressed: { opacity: 0.6 },
  cover: { borderRadius: 6 },
  meta: { flex: 1, justifyContent: "center", gap: 3 },
  title: {},
  details: { flexDirection: "row" },
  detail: { opacity: 0.7 },
  shrink: { flexShrink: 1 },
  titleRow: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  ribbon: { opacity: 0.8 },
});
