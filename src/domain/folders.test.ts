import assert from "node:assert/strict";
import { test } from "node:test";

import { bookCount, booksIn, childFolders, cleanName, createFolder, deleteFolder, moveBooks, moveFolder, parseFolders, pathTo, renameFolder, MAX_DEPTH } from "./folders.ts";
import { emptyLibrary, parseLibrary, serializeLibrary, upsertBook, type Library } from "./library.ts";

const facts = (id: string) => ({ id, hash: id, size: 1, title: id, authors: [], language: null, publisher: null, series: null, seriesIndex: null, coverUri: null });

function withBooks(...ids: string[]): Library {
  let library = emptyLibrary();
  for (const id of ids) library = upsertBook(library, facts(id), null, 1);
  return library;
}

function make(library: Library, parent: string | null, name: string, id: string): Library {
  const result = createFolder(library, parent, name, 5, id);
  assert.equal(result.refused, undefined, `${name}: ${result.refused}`);
  return result.library;
}

test("names are trimmed, squeezed and capped; empty names are refused", () => {
  assert.equal(cleanName("  Sci   fi  "), "Sci fi");
  assert.equal(cleanName("   "), null);
  assert.equal(cleanName("x".repeat(200))?.length, 80);
  assert.equal(createFolder(emptyLibrary(), null, "  ").refused, "name");
});

test("folders nest, list by name, and give their path", () => {
  let library = make(emptyLibrary(), null, "Novels", "fa");
  library = make(library, null, "Essays", "fb");
  library = make(library, "fa", "Russian", "fc");
  library = make(library, "fc", "Tolstoy", "fd");
  assert.deepEqual(childFolders(library.folders, null).map((f) => f.name), ["Essays", "Novels"]);
  assert.deepEqual(pathTo(library.folders, "fd").map((f) => f.name), ["Novels", "Russian", "Tolstoy"]);
  assert.deepEqual(pathTo(library.folders, null), []);
});

test("a name is unique among siblings, ignoring case, but may repeat elsewhere", () => {
  let library = make(emptyLibrary(), null, "Novels", "fa");
  assert.equal(createFolder(library, null, "novels").refused, "taken");
  library = make(library, "fa", "Novels", "fb");
  assert.equal(renameFolder(library, "fb", "NOVELS").library.folders.find((f) => f.id === "fb")?.name, "NOVELS");
  library = make(library, null, "Essays", "fc");
  assert.equal(renameFolder(library, "fc", "Novels").refused, "taken");
});

test("a folder can't move into itself or its own subfolders, and depth is capped", () => {
  let library = make(emptyLibrary(), null, "A", "fa");
  library = make(library, "fa", "B", "fb");
  library = make(library, "fb", "C", "fc");
  assert.equal(moveFolder(library, "fa", "fa").refused, "inside");
  assert.equal(moveFolder(library, "fa", "fc").refused, "inside");
  assert.equal(moveFolder(library, "fc", null).library.folders.find((f) => f.id === "fc")?.parentId, null);
  let deep = emptyLibrary();
  let parent: string | null = null;
  for (let i = 0; i < MAX_DEPTH; i++) {
    deep = make(deep, parent, `L${i}`, `fl${i}`);
    parent = `fl${i}`;
  }
  assert.equal(createFolder(deep, parent, "too deep").refused, "deep");
});

test("books move between folders and unfiled; counts include subfolders", () => {
  let library = withBooks("b1", "b2", "b3");
  library = make(library, null, "A", "fa");
  library = make(library, "fa", "B", "fb");
  library = moveBooks(library, ["b1"], "fa").library;
  library = moveBooks(library, ["b2", "nope"], "fb").library;
  assert.deepEqual(booksIn(library.books, null).map((b) => b.id), ["b3"]);
  assert.deepEqual(booksIn(library.books, "fa").map((b) => b.id), ["b1"]);
  assert.equal(bookCount(library, "fa"), 2);
  assert.equal(moveBooks(library, ["b3"], "fz").refused, "missing");
});

test("deleting a folder never loses books unless asked: they move up to its parent", () => {
  let library = withBooks("b1", "b2", "b3");
  library = make(library, null, "A", "fa");
  library = make(library, "fa", "B", "fb");
  library = make(library, "fb", "C", "fc");
  library = moveBooks(library, ["b1"], "fb").library;
  library = moveBooks(library, ["b2"], "fc").library;
  const kept = deleteFolder(library, "fb");
  assert.deepEqual(kept.doomed, []);
  assert.deepEqual(kept.library.folders.map((f) => f.id), ["fa"]);
  assert.equal(kept.library.books.length, 3);
  assert.deepEqual(booksIn(kept.library.books, "fa").map((b) => b.id), ["b1", "b2"]);
  const gone = deleteFolder(library, "fb", "delete");
  assert.deepEqual(gone.doomed, ["b1", "b2"]);
  assert.deepEqual(gone.library.books.map((b) => b.id), ["b3"]);
});

test("folders and book folders round-trip; a file without folders reads with every book unfiled", () => {
  let library = withBooks("b1");
  library = make(library, null, "A", "fa");
  library = moveBooks(library, ["b1"], "fa").library;
  const back = parseLibrary(serializeLibrary(library));
  assert.deepEqual(back.folders, library.folders);
  assert.equal(back.books[0].folderId, "fa");
  const old = JSON.parse(serializeLibrary(withBooks("b1")));
  delete old.folders;
  delete old.books[0].folderId;
  const read = parseLibrary(JSON.stringify(old));
  assert.deepEqual(read.folders, []);
  assert.equal(read.books[0].folderId, null);
});

test("a damaged folder list is repaired: bad ids, empty names, lost parents and cycles", () => {
  const folders = parseFolders([
    { id: "fa", parentId: "fb", name: "A" },
    { id: "fb", parentId: "fa", name: "B" },
    { id: "fc", parentId: "gone", name: "C" },
    { id: "bad id", name: "D" },
    { id: "fe", name: "  " },
    { id: "fa", name: "dup" },
  ]);
  assert.deepEqual(folders.map((f) => f.id), ["fa", "fb", "fc"]);
  assert.equal(folders.find((f) => f.id === "fc")?.parentId, null);
  // The cycle is broken: at least one of A and B is top level, and both have a path that ends.
  assert.ok(folders.some((f) => (f.id === "fa" || f.id === "fb") && f.parentId === null));
  assert.ok(pathTo(folders, "fa").length <= 2 && pathTo(folders, "fb").length <= 2);
  // A book in a folder that no longer exists is unfiled.
  const read = parseLibrary(JSON.stringify({ folders: [], books: [{ id: "b1", folderId: "fa" }] }));
  assert.equal(read.books[0].folderId, null);
});

test("an imported book goes into the folder it was imported from; a re-import stays put", () => {
  let library = make(emptyLibrary(), null, "A", "fa");
  library = upsertBook(library, facts("b1"), null, 1, "fa");
  assert.equal(library.books[0].folderId, "fa");
  library = moveBooks(library, ["b1"], null).library;
  library = upsertBook(library, facts("b1"), null, 2, "fa");
  assert.equal(library.books[0].folderId, null);
  assert.equal(upsertBook(emptyLibrary(), facts("b2"), null, 1, "fz").books[0].folderId, null);
});
