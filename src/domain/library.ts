/**
 * The M1b library index. One JSON document, written whole by the native store.
 * SQLite replaces it in Milestone 2, when saved positions get their own table.
 * Parsing never throws: a damaged index keeps the rows it can read.
 */
import { emptyCustomization, parseCustomization, type Customization } from "../settings/customization.ts";
import { DEFAULT_LOOK, legacyShelfValues, parseLook, type LibraryLook } from "./library-look.ts";
import { cleanPosition } from "./position.ts";
import { cleanMark, type ReadingMark } from "./reading-mark.ts";
import { cleanFolderId, parseFolders, type Folder } from "./folders.ts";
import { cleanGenreList } from "./genres.ts";

export type Flow = "paginated" | "scrolled";

export type LibraryBook = {
  id: string;
  hash: string;
  size: number;
  title: string;
  authors: string[];
  language: string | null;
  publisher: string | null;
  series: string | null;
  seriesIndex: string | null;
  coverUri: string | null;
  addedAt: number;
  lastOpenedAt: number | null;
  /** Last reported location, with the fallback used when the CFI does not resolve. */
  cfi: string | null;
  fraction: number | null;
  sectionIndex: number | null;
  sectionFraction: number | null;
  /** The reading bookmark (C7): set and removed only by the reader, never by reading. */
  readingMark: ReadingMark | null;
  /** The folder the book is in, or null when unfiled (docs/library-folders.md). */
  folderId: string | null;
  /** The EPUB's dc:subject entries as the book gives them (L2). Empty for books imported before L2 until they are opened. */
  subjects: string[];
  /** The reader's own genres; null means "use the cleaned subjects" (src/domain/genres.ts). */
  genres: string[] | null;
};

/** "reading": tap zones follow the book's page direction. "screen": right is always forward. */
export type TapZones = "reading" | "screen";

/** How the shelf groups books: by folder (default), all books flat, or by genre (L2). */
export type ShelfView = "folders" | "all" | "genres";

export type Settings = {
  tapZones: TapZones;
  shelfView: ShelfView;
};

export type Library = {
  /** 2 since the Reading Look hub (C1). Version 1 files parse unchanged; the native store keeps a backup of the last version 1 file. */
  version: 2;
  flow: Flow;
  settings: Settings;
  /** How the shelf looks (src/domain/library-look.ts). */
  look: LibraryLook;
  /** Reading look: global values, profiles, per-book overrides (src/settings). */
  custom: Customization;
  /** Folders, nested by parentId. Added without a version change: older files have none, so every book is unfiled. */
  folders: Folder[];
  books: LibraryBook[];
};

export const DEFAULT_SETTINGS: Settings = { tapZones: "reading", shelfView: "folders" };

const BOOK_ID = /^[A-Za-z0-9_-]{1,80}$/;

export function emptyLibrary(): Library {
  return { version: 2, flow: "paginated", settings: { ...DEFAULT_SETTINGS }, look: DEFAULT_LOOK, custom: emptyCustomization(), folders: [], books: [] };
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function parseBook(value: unknown): LibraryBook | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const id = str(raw.id);
  if (!id || !BOOK_ID.test(id)) return null;
  const position = cleanPosition({
    cfi: raw.cfi,
    fraction: raw.fraction,
    sectionIndex: raw.sectionIndex,
    sectionFraction: raw.sectionFraction,
  });
  return {
    id,
    hash: str(raw.hash) ?? "",
    size: num(raw.size) ?? 0,
    title: str(raw.title) ?? id,
    authors: Array.isArray(raw.authors) ? raw.authors.filter((a): a is string => typeof a === "string") : [],
    language: str(raw.language),
    publisher: str(raw.publisher),
    series: str(raw.series),
    seriesIndex: str(raw.seriesIndex),
    coverUri: str(raw.coverUri),
    addedAt: num(raw.addedAt) ?? 0,
    lastOpenedAt: num(raw.lastOpenedAt),
    cfi: str(raw.cfi),
    fraction: position.fraction,
    sectionIndex: position.sectionIndex,
    sectionFraction: position.sectionFraction,
    readingMark: cleanMark(raw.readingMark),
    folderId: typeof raw.folderId === "string" ? raw.folderId : null,
    subjects: strings(raw.subjects).slice(0, 32),
    genres: Array.isArray(raw.genres) ? cleanGenreList(strings(raw.genres)) : null,
  };
}

export function parseLibrary(json: string | null | undefined): Library {
  if (!json) return emptyLibrary();
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return emptyLibrary();
  }
  if (!value || typeof value !== "object") return emptyLibrary();
  const raw = value as { flow?: unknown; books?: unknown; settings?: unknown; look?: unknown; custom?: unknown; folders?: unknown };
  const folders = parseFolders(raw.folders);
  const books: LibraryBook[] = [];
  const seen = new Set<string>();
  for (const item of Array.isArray(raw.books) ? raw.books : []) {
    const book = parseBook(item);
    if (!book || seen.has(book.id)) continue;
    seen.add(book.id);
    books.push({ ...book, folderId: cleanFolderId(book.folderId, folders) });
  }
  return {
    version: 2,
    flow: raw.flow === "scrolled" ? "scrolled" : "paginated",
    settings: parseSettings(raw.settings),
    look: parseLook(raw.look),
    custom: withLegacyShelf(parseCustomization(raw.custom), raw.look),
    folders,
    books,
  };
}

/**
 * C6 moved the shelf options from the look into the registry. A file from
 * before keeps them in its look: they go to the global layer, unless it
 * already has its own (a file saved since, which no longer writes them).
 */
function withLegacyShelf(custom: Customization, look: unknown): Customization {
  const legacy = legacyShelfValues(look);
  const missing = Object.entries(legacy).filter(([key]) => !(key in custom.global));
  if (missing.length === 0) return custom;
  return { ...custom, global: { ...custom.global, ...Object.fromEntries(missing) } };
}

function parseSettings(value: unknown): Settings {
  const raw = (value && typeof value === "object" ? value : {}) as { tapZones?: unknown; shelfView?: unknown };
  return {
    tapZones: raw.tapZones === "screen" ? "screen" : DEFAULT_SETTINGS.tapZones,
    shelfView: raw.shelfView === "all" || raw.shelfView === "genres" ? raw.shelfView : DEFAULT_SETTINGS.shelfView,
  };
}

export function updateSettings(library: Library, patch: Partial<Settings>): Library {
  const settings = parseSettings({ ...library.settings, ...patch });
  if (settings.tapZones === library.settings.tapZones && settings.shelfView === library.settings.shelfView) return library;
  return { ...library, settings };
}

export function serializeLibrary(library: Library): string {
  return JSON.stringify(library);
}

/** A file name without its folder and extension, for books with no title. */
export function titleFromFileName(name: string | null | undefined): string | null {
  if (!name) return null;
  const base = name.split(/[\\/]/).pop() ?? "";
  const stem = base.replace(/\.epub$/i, "").replace(/[_]+/g, " ").trim();
  return stem.length > 0 ? stem : null;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

export type ImportFacts = {
  id: string;
  hash: string;
  size: number;
  title: string | null;
  authors: string[];
  language: string | null;
  publisher: string | null;
  series: string | null;
  seriesIndex: string | null;
  coverUri: string | null;
  /** dc:subject entries; absent from an app build older than L2. */
  subjects?: string[];
};

/**
 * Adds a book, or refreshes the metadata of one already there.
 * A re-import keeps the reading position, the date it was added and its folder.
 */
export function upsertBook(library: Library, facts: ImportFacts, fileName: string | null, now: number, folderId: string | null = null): Library {
  const existing = library.books.find((book) => book.id === facts.id);
  const title = facts.title ?? titleFromFileName(fileName) ?? facts.id;
  const next: LibraryBook = {
    id: facts.id,
    hash: facts.hash,
    size: facts.size,
    title,
    authors: facts.authors,
    language: facts.language,
    publisher: facts.publisher,
    series: facts.series,
    seriesIndex: facts.seriesIndex,
    coverUri: facts.coverUri,
    addedAt: existing?.addedAt ?? now,
    lastOpenedAt: existing?.lastOpenedAt ?? null,
    cfi: existing?.cfi ?? null,
    fraction: existing?.fraction ?? null,
    sectionIndex: existing?.sectionIndex ?? null,
    sectionFraction: existing?.sectionFraction ?? null,
    readingMark: existing?.readingMark ?? null,
    // A new book goes into the folder it was imported from; a re-import stays where it is.
    folderId: existing ? existing.folderId : library.folders.some((f) => f.id === folderId) ? folderId : null,
    // Subjects come from the file; the reader's own genres are kept.
    subjects: facts.subjects ? facts.subjects.slice(0, 32) : (existing?.subjects ?? []),
    genres: existing?.genres ?? null,
  };
  const books = existing
    ? library.books.map((book) => (book.id === facts.id ? next : book))
    : [...library.books, next];
  return { ...library, books };
}

export function removeBook(library: Library, id: string): Library {
  return { ...library, books: library.books.filter((book) => book.id !== id) };
}

/**
 * Records where the reader is. A missing or non-finite part keeps what was
 * saved before, so one bad report never erases a good position.
 */
export function recordPosition(library: Library, id: string, report: PositionReport, now: number): Library {
  let changed = false;
  const clean = cleanPosition(report);
  const books = library.books.map((book) => {
    if (book.id !== id) return book;
    changed = true;
    const sectionIndex = clean.sectionIndex ?? book.sectionIndex;
    return {
      ...book,
      cfi: report.cfi,
      fraction: clean.fraction ?? book.fraction,
      sectionIndex,
      sectionFraction:
        clean.sectionIndex !== null ? clean.sectionFraction : sectionIndex === book.sectionIndex ? book.sectionFraction : null,
      lastOpenedAt: now,
    };
  });
  return changed ? { ...library, books } : library;
}

export type PositionReport = {
  cfi: string;
  fraction: number | null;
  sectionIndex?: number | null;
  sectionFraction?: number | null;
};

/** Sets or removes one book's reading bookmark. The only change to it anywhere (C7). */
export function setReadingMark(library: Library, id: string, mark: ReadingMark | null): Library {
  if (!library.books.some((book) => book.id === id)) return library;
  return { ...library, books: library.books.map((book) => (book.id === id ? { ...book, readingMark: mark } : book)) };
}

export function markOpened(library: Library, id: string, now: number): Library {
  return {
    ...library,
    books: library.books.map((book) => (book.id === id ? { ...book, lastOpenedAt: now } : book)),
  };
}

export function setFlow(library: Library, flow: Flow): Library {
  return library.flow === flow ? library : { ...library, flow };
}

/** Recently opened first, then recently added. */
export function sortedBooks(library: Library): LibraryBook[] {
  return [...library.books].sort((a, b) => {
    const opened = (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0);
    if (opened !== 0) return opened;
    return b.addedAt - a.addedAt;
  });
}

export function findBook(library: Library, id: string): LibraryBook | null {
  return library.books.find((book) => book.id === id) ?? null;
}
