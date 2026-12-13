import assert from "node:assert/strict";
import { test } from "node:test";

import { addGenre, cleanSubjects, genresFromSubject, genresOf, groupByGenre, removeGenre, renameGenre, resetGenres } from "./genres.ts";
import { emptyLibrary, parseLibrary, upsertBook, type ImportFacts, type Library } from "./library.ts";

// Project Gutenberg's subjects for Frankenstein (pg84) and Moby-Dick (pg2701), as the EPUBs list them.
const FRANKENSTEIN = [
  "Science fiction",
  "Horror tales",
  "Gothic fiction",
  "Monsters -- Fiction",
  "Frankenstein's monster (Fictitious character) -- Fiction",
  "Frankenstein, Victor (Fictitious character) -- Fiction",
  "Scientists -- Fiction",
  "PR",
];
const MOBY = [
  "Whaling -- Fiction",
  "Sea stories",
  "Psychological fiction",
  "Ship captains -- Fiction",
  "Adventure stories",
  "Mentally ill -- Fiction",
  "Ahab, Captain (Fictitious character) -- Fiction",
  "Whales -- Fiction",
  "Whaling ships -- Fiction",
  "PS",
];

test("Library of Congress headings keep their topic and drop class codes", () => {
  assert.deepEqual(cleanSubjects(FRANKENSTEIN), [
    "Science fiction",
    "Horror tales",
    "Gothic fiction",
    "Monsters",
    "Frankenstein's monster",
    "Frankenstein, Victor",
    "Scientists",
  ]);
  const moby = cleanSubjects(MOBY);
  assert.equal(moby.length, 8);
  assert.deepEqual(moby.slice(0, 3), ["Whaling", "Sea stories", "Psychological fiction"]);
  assert.ok(!moby.includes("PS"));
});

test("BISAC paths take their most specific step, in sentence case", () => {
  assert.deepEqual(genresFromSubject("FICTION / Science Fiction / General"), ["Science fiction"]);
  assert.deepEqual(genresFromSubject("FICTION / FANTASY / EPIC"), ["Epic"]);
  assert.deepEqual(genresFromSubject("Fiction / General"), []);
  assert.deepEqual(genresFromSubject("Adventure; sea stories"), ["Adventure", "Sea stories"]);
});

test("case-folded duplicates merge and the list is capped", () => {
  assert.deepEqual(cleanSubjects(["Fantasy", "fantasy", "FANTASY -- Fiction", " Fantasy. "]), ["Fantasy"]);
  assert.equal(cleanSubjects(Array.from({ length: 20 }, (_, i) => `Topic ${i}`)).length, 8);
  assert.deepEqual(cleanSubjects(["Fiction", "823", "PZ7.1", ""]), []);
});

test("a genre the reader types is kept even when a file's subject would be dropped", () => {
  const library = addGenre(sample(), "plain", "fiction");
  assert.deepEqual(library.books.find((b) => b.id === "plain")!.genres, ["Fiction"]);
});

function sample(): Library {
  const facts = (id: string, subjects: string[]): ImportFacts => ({
    id,
    hash: id,
    size: 1,
    title: id,
    authors: [],
    language: null,
    publisher: null,
    series: null,
    seriesIndex: null,
    coverUri: null,
    subjects,
  });
  let library = emptyLibrary();
  library = upsertBook(library, facts("frank", FRANKENSTEIN), null, 1);
  library = upsertBook(library, facts("moby", MOBY), null, 2);
  library = upsertBook(library, facts("plain", []), null, 3);
  return library;
}

test("groups: a book in each genre, books without any last", () => {
  const groups = groupByGenre(sample().books);
  assert.equal(groups.at(-1)?.genre, null);
  assert.deepEqual(groups.at(-1)?.books.map((b) => b.id), ["plain"]);
  const names = groups.map((g) => g.genre);
  assert.ok(names.indexOf("Gothic fiction") < names.indexOf("Sea stories"));
});

test("editing copies the subjects, keeps through a re-import, and resets", () => {
  let library = sample();
  library = addGenre(library, "plain", "Poetry");
  library = removeGenre(library, "frank", "monsters");
  const frank = library.books.find((b) => b.id === "frank")!;
  assert.ok(frank.genres && !frank.genres.includes("Monsters") && frank.genres.includes("Gothic fiction"));
  // A re-import refreshes subjects but keeps the reader's genres.
  const again = upsertBook(library, { ...frank, title: "Frankenstein", subjects: ["Horror tales"] }, null, 9);
  assert.deepEqual(again.books.find((b) => b.id === "frank")!.genres, frank.genres);
  assert.deepEqual(again.books.find((b) => b.id === "frank")!.subjects, ["Horror tales"]);
  const reset = resetGenres(again, "frank");
  assert.deepEqual(genresOf(reset.books.find((b) => b.id === "frank")!), ["Horror tales"]);
});

test("rename merges everywhere; an empty name removes the genre", () => {
  let library = renameGenre(sample(), "gothic fiction", "Horror tales");
  const frank = genresOf(library.books.find((b) => b.id === "frank")!);
  assert.equal(frank.filter((g) => g === "Horror tales").length, 1);
  assert.ok(!frank.includes("Gothic fiction"));
  library = renameGenre(library, "Sea stories", "");
  assert.ok(!genresOf(library.books.find((b) => b.id === "moby")!).includes("Sea stories"));
  // Books not holding the genre are untouched (still on their subjects).
  assert.equal(library.books.find((b) => b.id === "plain")!.genres, null);
});

test("a library file round-trips subjects, genres and the shelf view; older files get defaults", () => {
  const library = { ...addGenre(sample(), "plain", "Poetry"), settings: { tapZones: "reading" as const, shelfView: "genres" as const } };
  const back = parseLibrary(JSON.stringify(library));
  assert.equal(back.settings.shelfView, "genres");
  assert.deepEqual(back.books.find((b) => b.id === "plain")!.genres, ["Poetry"]);
  assert.deepEqual(back.books.find((b) => b.id === "moby")!.subjects, MOBY);
  const old = parseLibrary(JSON.stringify({ version: 2, books: [{ id: "a", title: "A" }] }));
  assert.equal(old.settings.shelfView, "folders");
  assert.deepEqual(old.books[0].subjects, []);
  assert.equal(old.books[0].genres, null);
});
