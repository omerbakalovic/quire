import type { Library, LibraryBook } from "./library.ts";

/**
 * Genres, L2 of docs/library-folders.md. A book's genres are the reader's own
 * list when they have edited it, else its cleaned dc:subject entries. Books
 * have any number of genres (folders are the one-place-per-book grouping).
 */

export const MAX_GENRES = 8;
export const MAX_GENRE = 60;

/** Subdivisions that say what form a book takes, not what it is about. */
const FORM = new Set(["fiction", "juvenile fiction", "juvenile literature", "general", "history and criticism", "translations into english", "early works to 1800", "texts"]);

/** Library of Congress class codes ("PR", "PS3515", "PZ") and Dewey numbers, as some files list them as subjects. */
const CODE = /^(?:[A-Z]{1,3}\d*(?:\.\d+)?|\d{3}(?:\.\d+)?)$/;

/** `strict` (for a file's subjects) also drops class codes and form words; a name the reader typed is kept as typed. */
function tidy(text: string, strict = false): string | null {
  const clean = text
    .replace(/\s*\([^)]*\)\s*/g, " ") // "(Fictitious character)", "(Imaginary place)"
    .replace(/\s+/g, " ")
    .replace(/^[\s.,;:]+|[\s.,;:]+$/g, "")
    .trim();
  if (!clean || (strict && (CODE.test(clean) || FORM.has(clean.toLowerCase())))) return null;
  const capped = clean.length > MAX_GENRE ? clean.slice(0, MAX_GENRE).trimEnd() : clean;
  return capped.charAt(0).toLocaleUpperCase() + capped.slice(1);
}

/**
 * One subject entry to the genres it names:
 * - Library of Congress headings: "Whaling -- Fiction" → "Whaling" (the topic, not its subdivisions).
 * - BISAC paths: "FICTION / Science Fiction / General" → "Science fiction" (the most specific part).
 * - Lists in one entry: "Adventure; Sea stories" → both.
 */
export function genresFromSubject(subject: string): string[] {
  const out: string[] = [];
  for (const part of subject.split(/\s*[;|]\s*/)) {
    let topic = part;
    if (topic.includes("--")) topic = topic.split("--")[0];
    else if (topic.includes("/")) {
      const steps = topic.split("/").map((s) => s.trim()).filter((s) => s && !FORM.has(s.toLowerCase()));
      topic = steps[steps.length - 1] ?? "";
      // BISAC writes its steps in capitals; a shouted step reads as a sentence.
      if (topic === topic.toUpperCase()) topic = topic.toLowerCase();
      else if (/^[A-Z][a-z]+(?: [A-Z][a-z]+)+$/.test(topic)) topic = topic.charAt(0) + topic.slice(1).toLowerCase();
    }
    const clean = tidy(topic, true);
    if (clean) out.push(clean);
  }
  return out;
}

/** Case-folded duplicates merged (the first spelling wins), capped at MAX_GENRES. */
export function cleanGenreList(genres: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const genre of genres) {
    const clean = tidy(genre);
    if (!clean) continue;
    const key = clean.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length === MAX_GENRES) break;
  }
  return out;
}

export function cleanSubjects(subjects: readonly string[]): string[] {
  return cleanGenreList(subjects.flatMap(genresFromSubject));
}

export function genresOf(book: Pick<LibraryBook, "subjects" | "genres">): string[] {
  return book.genres ?? cleanSubjects(book.subjects);
}

export type GenreGroup = { genre: string | null; books: LibraryBook[] };

/** One group per genre, by name, a book in each of its genres; books with none last, under null. */
export function groupByGenre(books: readonly LibraryBook[]): GenreGroup[] {
  const groups = new Map<string, { genre: string; books: LibraryBook[] }>();
  const none: LibraryBook[] = [];
  for (const book of books) {
    const genres = genresOf(book);
    if (genres.length === 0) none.push(book);
    for (const genre of genres) {
      const key = genre.toLocaleLowerCase();
      const group = groups.get(key) ?? { genre, books: [] };
      group.books.push(book);
      groups.set(key, group);
    }
  }
  const named: GenreGroup[] = [...groups.values()].sort((a, b) => a.genre.localeCompare(b.genre, undefined, { sensitivity: "base", numeric: true }));
  return none.length > 0 ? [...named, { genre: null, books: none }] : named;
}

/** Every genre in the library, by name, for suggestions. */
export function allGenres(books: readonly LibraryBook[]): string[] {
  return groupByGenre(books).flatMap((group) => (group.genre ? [group.genre] : []));
}

/** Give a book its own genre list. Editing copies the subjects first, as built-in themes are copied. */
export function setGenres(library: Library, bookId: string, genres: readonly string[]): Library {
  const clean = cleanGenreList(genres);
  return { ...library, books: library.books.map((b) => (b.id === bookId ? { ...b, genres: clean } : b)) };
}

export function addGenre(library: Library, bookId: string, genre: string): Library {
  const book = library.books.find((b) => b.id === bookId);
  return book ? setGenres(library, bookId, [...genresOf(book), genre]) : library;
}

export function removeGenre(library: Library, bookId: string, genre: string): Library {
  const book = library.books.find((b) => b.id === bookId);
  const key = genre.toLocaleLowerCase();
  return book ? setGenres(library, bookId, genresOf(book).filter((g) => g.toLocaleLowerCase() !== key)) : library;
}

/** Back to the file's own subjects. */
export function resetGenres(library: Library, bookId: string): Library {
  return { ...library, books: library.books.map((b) => (b.id === bookId ? { ...b, genres: null } : b)) };
}

/** Rename (or merge into another) a genre in every book that has it. An empty name removes it everywhere. */
export function renameGenre(library: Library, from: string, to: string): Library {
  const key = from.toLocaleLowerCase();
  return {
    ...library,
    books: library.books.map((b) => {
      const genres = genresOf(b);
      if (!genres.some((g) => g.toLocaleLowerCase() === key)) return b;
      return { ...b, genres: cleanGenreList(genres.flatMap((g) => (g.toLocaleLowerCase() === key ? (to.trim() ? [to] : []) : [g]))) };
    }),
  };
}
