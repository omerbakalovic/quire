# Library folders and genres: plan

Status: **L1 built** (2026-12-13, PR on branch claude/project-thread-u60e8h): folder model in `src/domain/folders.ts`, store actions, shelf with folder rows, breadcrumb, Back up a level, All books toggle, folder sheet, folder picker in the book sheet, import into the open folder. L2 built after it (genres: `subjects` from the importer and on open, `src/domain/genres.ts`, shelf view Folders / All books / Genres remembered in `settings.shelfView`, genre chips in the book sheet, rename or remove a genre everywhere). L3 not started. Spec: EPUB_READER_PROMPT.md section J and Milestone 5. Omer's goals: a library organizable in folders and by genre or theme; the default stays stripped down.

## Principles

- **Nothing new shows until it is used.** With no folders the shelf looks exactly as today. Genres show only when turned on.
- **Books are never deleted by organizing.** Deleting a folder asks: move its books out (default) or delete them too, with the count named.
- **Local only.** Folders and genres live in the library file; no service is asked for genres.
- **One place per book** (spec: a book lives in one folder or is unfiled). Genres are the many-per-book grouping.

## Data

- `Library.folders: { id, parentId | null, name, order, createdAt }[]`, nested to any depth, names unique among siblings.
- `LibraryBook.folderId: string | null` (null = Unfiled).
- `LibraryBook.subjects: string[]` from the EPUB's `dc:subject` (read at import by the native inspector, and filled in for books already in the library the next time each is opened, from foliate's metadata).
- `LibraryBook.genres: string[] | null`: the reader's own genres; null means "use the subjects". Editing genres copies the subjects first, like built-in themes.
- As built, the library file stays version 2: `folders` and `folderId` are optional fields, so older files parse unchanged and an older app ignores them. (Planned: version 3; no folders, every book Unfiled.) Folders sort by name; no `order` field yet.
- Pure helpers in `src/domain/folders.ts`, tested: create, rename, move (refusing a folder into itself or its own subfolder), delete (move books out to the parent, or delete them), path for the breadcrumb, books in a folder, counts.

## Milestones

**L1. Folders.**
- Library screen: folders as rows above the books of the current folder, then the books; a breadcrumb at the top once you are inside a folder; Back goes up a level.
- "New folder" in the library's menu; long press on a folder: Rename, Move, Delete.
- Book sheet: "Move to folder…" opens a folder picker (with New folder); the sheet shows the book's folder.
- A folder row shows its name, book count and a mosaic of up to four covers (only when covers are shown in the shelf look).
- An "All books" toggle in the library header shows every book flat, as today, ignoring folders. When there are no folders the header shows nothing new.
- Search and sort keep working inside a folder.

**L2. Genres.**
- `subjects` from import (Kotlin inspector change, needs an APK rebuild) and from open (page reports `book.metadata.subject`).
- Subjects are cleaned: split "Fiction / Science Fiction" and "Fiction -- Adventure", trim, drop Library of Congress noise like "PR", case-folded duplicates merged; capped at 8 per book.
- A "Genres" view in the library header next to Folders: one group per genre with its books; a book shows in each of its genres; books with none go under "No genre".
- Book sheet: genres as chips, edit (add, remove, rename everywhere).
- Setting `library.groupBy`: `folders` (default) or `genres`, remembered. (As built: `settings.shelfView` = `folders` | `all` | `genres`, with a switch in Settings, Library, and links in the shelf's bar once it shows.)

**L3. Organizing many books.**
- Multi-select on the shelf (long press a book): Move, Set genre, Delete.
- Sort (title, author, recently read, added, progress) and Unread / Reading / Finished filter, per folder.
- Drag a book onto a folder row (PanResponder, as the bars editor does).

## Testing

- Unit tests for every folder operation and the version 2 to 3 migration (a version 2 file reads back the same books, positions, bookmarks and looks).
- Subject cleaning on real Gutenberg subjects (Frankenstein, Moby-Dick, Pride and Prejudice) and the fixtures.
- Emulator: create, nest, rename, move, delete both ways; Back through levels; a library of 200 books stays smooth (spec's Milestone 5 done-when).

## Open questions, with defaults

1. Should Genres also be a way to *file* books (choose a genre instead of a folder)? Default: no, genres stay many-per-book labels.
2. Folder order: by name (default) or by hand? Default: by name, with manual order later if wanted.
3. Where does a newly imported book go: Unfiled (default), or the folder you are in when you import? Default: the folder you are in.
