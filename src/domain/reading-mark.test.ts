import assert from "node:assert/strict";
import { test } from "node:test";

import { markOpened, parseLibrary, recordPosition, serializeLibrary, setFlow, setReadingMark, upsertBook, type Library } from "./library.ts";
import { cleanMark, excerptOf, markPlace, markPosition, sameMarkPlace, type ReadingMark } from "./reading-mark.ts";

const MARK: ReadingMark = {
  cfi: "epubcfi(/6/14!/4/2,/1:0,/3:12)",
  fraction: 0.31,
  sectionIndex: 6,
  sectionFraction: 0.25,
  chapter: "Chapter 4",
  excerpt: "It was the best of times…",
  setAt: 1764331200000,
};

function library(): Library {
  return parseLibrary(
    JSON.stringify({
      books: [
        { id: "b1", title: "One", cfi: "epubcfi(/6/2!/4/2)", fraction: 0.1, sectionIndex: 1, sectionFraction: 0.5, readingMark: MARK },
        { id: "b2", title: "Two" },
      ],
    }),
  );
}

test("a stored bookmark is read back as it was saved, and survives a save", () => {
  const lib = library();
  assert.deepEqual(lib.books[0].readingMark, MARK);
  assert.equal(lib.books[1].readingMark, null);
  assert.deepEqual(parseLibrary(serializeLibrary(lib)).books[0].readingMark, MARK);
});

test("a damaged bookmark is dropped or cleaned, never thrown", () => {
  assert.equal(cleanMark(null), null);
  assert.equal(cleanMark("x"), null);
  assert.equal(cleanMark({ chapter: "Only a label" }), null, "no place to go to");
  assert.deepEqual(cleanMark({ cfi: "not a cfi", fraction: 2, chapter: 4 }), {
    cfi: null,
    fraction: 1,
    sectionIndex: null,
    sectionFraction: null,
    chapter: null,
    excerpt: null,
    setAt: 0,
  });
});

/**
 * The one invariant (roadmap C7): only Set and Remove change the bookmark.
 * Every other write the reader makes leaves it byte-identical.
 */
test("reading, opening, flow changes and a re-import never move the bookmark", () => {
  const before = JSON.stringify(library().books[0].readingMark);
  let lib = library();
  // Page turns, Contents, the slider, links, notes and the jump-back history all save through recordPosition.
  for (let i = 0; i < 50; i++) {
    lib = recordPosition(lib, "b1", { cfi: `epubcfi(/6/${2 * i + 2}!/4/2)`, fraction: i / 50, sectionIndex: i, sectionFraction: 0.5 }, 1000 + i);
  }
  lib = markOpened(lib, "b1", 5000);
  lib = setFlow(lib, "scrolled");
  lib = setFlow(lib, "paginated");
  lib = upsertBook(lib, { id: "b1", hash: "h", size: 1, title: "One again", authors: [], language: null, publisher: null, series: null, seriesIndex: null, coverUri: null }, null, 6000);
  lib = parseLibrary(serializeLibrary(lib));
  assert.equal(JSON.stringify(lib.books.find((b) => b.id === "b1")!.readingMark), before);
  assert.equal(lib.books.find((b) => b.id === "b1")!.cfi, "epubcfi(/6/100!/4/2)", "the last-read position did move");
});

test("Set and Remove change one book's bookmark and nothing else", () => {
  const lib = library();
  const moved = setReadingMark(lib, "b2", { ...MARK, chapter: "Elsewhere" });
  assert.equal(moved.books[1].readingMark?.chapter, "Elsewhere");
  assert.deepEqual(moved.books[0], lib.books[0]);
  const removed = setReadingMark(moved, "b1", null);
  assert.equal(removed.books[0].readingMark, null);
  assert.equal(removed.books[0].cfi, lib.books[0].cfi);
  assert.equal(setReadingMark(lib, "missing", MARK), lib);
});

test("an excerpt is the page's first words, folded and cut on a word", () => {
  assert.equal(excerptOf("  Call me\n\n Ishmael.  "), "Call me Ishmael.");
  assert.equal(excerptOf(""), null);
  assert.equal(excerptOf(null), null);
  const long = "Some years ago, never mind how long precisely, having little or no money in my purse";
  const cut = excerptOf(long)!;
  assert.ok(cut.endsWith("…"));
  assert.ok(cut.length <= 61);
  assert.ok(long.startsWith(cut.slice(0, -1)), "cut on a word, without a trailing comma");
  assert.equal(excerptOf("x".repeat(100))!.length, 61, "one long word is cut where it must be");
});

test("where a bookmark points, how it is named, and whether a page is it", () => {
  assert.deepEqual(markPosition(MARK), { cfi: MARK.cfi, fraction: 0.31, sectionIndex: 6, sectionFraction: 0.25 });
  assert.equal(markPlace(MARK, (p) => `${p}%`), "Chapter 4");
  assert.equal(markPlace({ ...MARK, chapter: null }, (p) => `${p}%`), "31%");
  assert.equal(markPlace({ ...MARK, chapter: null, fraction: null }, (p) => `${p}%`), null);
  assert.equal(sameMarkPlace(MARK, MARK.cfi), true);
  assert.equal(sameMarkPlace(MARK, "epubcfi(/6/2)"), false);
  assert.equal(sameMarkPlace(null, MARK.cfi), false);
});
