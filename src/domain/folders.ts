/**
 * Library folders (docs/library-folders.md, L1). Folders nest to any depth; a
 * book lives in one folder or is unfiled (folderId null). Every operation
 * returns a new library and never deletes a book unless asked to by name.
 * Kept free of React so it can be tested.
 */
import type { Library, LibraryBook } from "./library.ts";

export type Folder = {
  id: string;
  parentId: string | null;
  name: string;
  createdAt: number;
};

const FOLDER_ID = /^f[A-Za-z0-9_-]{1,40}$/;
export const MAX_NAME = 80;
export const MAX_DEPTH = 12;

/** A folder name as stored: trimmed, inner runs of spaces made one, at most MAX_NAME characters. Null when empty. */
export function cleanName(name: unknown): string | null {
  if (typeof name !== "string") return null;
  const clean = name.replace(/\s+/g, " ").trim().slice(0, MAX_NAME).trim();
  return clean.length > 0 ? clean : null;
}

/**
 * Folders from a library file, cleaned: unknown ids and empty names dropped,
 * a missing or cyclic parent made top level, duplicates by id dropped.
 */
export function parseFolders(raw: unknown): Folder[] {
  if (!Array.isArray(raw)) return [];
  const out: Folder[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const value = item as Record<string, unknown>;
    const id = typeof value.id === "string" && FOLDER_ID.test(value.id) ? value.id : null;
    const name = cleanName(value.name);
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    const parentId = typeof value.parentId === "string" ? value.parentId : null;
    const createdAt = typeof value.createdAt === "number" && Number.isFinite(value.createdAt) ? value.createdAt : 0;
    out.push({ id, parentId, name, createdAt });
  }
  const ids = new Set(out.map((f) => f.id));
  const fixed = out.map((f) => (f.parentId !== null && (!ids.has(f.parentId) || f.parentId === f.id) ? { ...f, parentId: null } : f));
  // Break cycles: walk up from each folder; one that meets itself goes to the top.
  const byId = new Map(fixed.map((f) => [f.id, f]));
  for (const folder of fixed) {
    const visited = new Set<string>([folder.id]);
    let at = folder.parentId;
    let steps = 0;
    while (at !== null && steps++ <= fixed.length) {
      if (visited.has(at)) {
        byId.set(folder.id, { ...folder, parentId: null });
        break;
      }
      visited.add(at);
      at = byId.get(at)?.parentId ?? null;
    }
  }
  return fixed.map((f) => byId.get(f.id)!);
}

/** A book's folder from a library file: kept only when the folder exists. */
export function cleanFolderId(raw: unknown, folders: readonly Folder[]): string | null {
  return typeof raw === "string" && folders.some((f) => f.id === raw) ? raw : null;
}

export function folderOf(folders: readonly Folder[], id: string | null): Folder | null {
  return id === null ? null : (folders.find((f) => f.id === id) ?? null);
}

/** The folders directly inside `parentId` (null = top level), by name. */
export function childFolders(folders: readonly Folder[], parentId: string | null): Folder[] {
  return folders.filter((f) => f.parentId === parentId).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true }));
}

/** The books directly in a folder (null = unfiled), in library order. */
export function booksIn(books: readonly LibraryBook[], folderId: string | null): LibraryBook[] {
  return books.filter((b) => (b.folderId ?? null) === folderId);
}

/** From the top level down to the folder, for the breadcrumb. Empty for the top level. */
export function pathTo(folders: readonly Folder[], id: string | null): Folder[] {
  const out: Folder[] = [];
  let at = folderOf(folders, id);
  while (at && out.length <= folders.length) {
    out.unshift(at);
    at = folderOf(folders, at.parentId);
  }
  return out;
}

/** The folder and everything inside it, at any depth. */
export function subtree(folders: readonly Folder[], id: string): Set<string> {
  const out = new Set<string>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const f of folders) {
      if (f.parentId !== null && out.has(f.parentId) && !out.has(f.id)) {
        out.add(f.id);
        grew = true;
      }
    }
  }
  return out;
}

/** How many books a folder holds, its subfolders' included. */
export function bookCount(library: Pick<Library, "books" | "folders">, id: string): number {
  const ids = subtree(library.folders, id);
  return library.books.filter((b) => b.folderId !== null && ids.has(b.folderId)).length;
}

export type FolderRefusal = "name" | "taken" | "missing" | "inside" | "deep";
export type FolderResult = { library: Library; folder?: Folder; refused?: FolderRefusal };

function nameTaken(folders: readonly Folder[], parentId: string | null, name: string, except: string | null = null): boolean {
  const key = name.toLocaleLowerCase();
  return folders.some((f) => f.parentId === parentId && f.id !== except && f.name.toLocaleLowerCase() === key);
}

function depthOf(folders: readonly Folder[], id: string | null): number {
  return pathTo(folders, id).length;
}

/** A new folder id; `random` is for tests. */
export function newFolderId(random: () => number = Math.random): string {
  return `f${Date.now().toString(36)}${Math.floor(random() * 36 ** 6).toString(36).padStart(6, "0")}`;
}

export function createFolder(library: Library, parentId: string | null, name: string, now = Date.now(), id = newFolderId()): FolderResult {
  const clean = cleanName(name);
  if (!clean) return { library, refused: "name" };
  if (parentId !== null && !folderOf(library.folders, parentId)) return { library, refused: "missing" };
  if (depthOf(library.folders, parentId) >= MAX_DEPTH) return { library, refused: "deep" };
  if (nameTaken(library.folders, parentId, clean)) return { library, refused: "taken" };
  const folder: Folder = { id, parentId, name: clean, createdAt: now };
  return { library: { ...library, folders: [...library.folders, folder] }, folder };
}

export function renameFolder(library: Library, id: string, name: string): FolderResult {
  const folder = folderOf(library.folders, id);
  if (!folder) return { library, refused: "missing" };
  const clean = cleanName(name);
  if (!clean) return { library, refused: "name" };
  if (nameTaken(library.folders, folder.parentId, clean, id)) return { library, refused: "taken" };
  const next = { ...folder, name: clean };
  return { library: { ...library, folders: library.folders.map((f) => (f.id === id ? next : f)) }, folder: next };
}

/** Move a folder under another (null = top level). Refuses a move into itself or its own subfolders. */
export function moveFolder(library: Library, id: string, parentId: string | null): FolderResult {
  const folder = folderOf(library.folders, id);
  if (!folder) return { library, refused: "missing" };
  if (parentId !== null && !folderOf(library.folders, parentId)) return { library, refused: "missing" };
  const inner = subtree(library.folders, id);
  if (parentId !== null && inner.has(parentId)) return { library, refused: "inside" };
  // The deepest folder inside keeps within MAX_DEPTH.
  const below = Math.max(...[...inner].map((f) => depthOf(library.folders, f) - depthOf(library.folders, id)));
  if (depthOf(library.folders, parentId) + 1 + below > MAX_DEPTH) return { library, refused: "deep" };
  if (nameTaken(library.folders, parentId, folder.name, id)) return { library, refused: "taken" };
  const next = { ...folder, parentId };
  return { library: { ...library, folders: library.folders.map((f) => (f.id === id ? next : f)) }, folder: next };
}

/** Put books in a folder (null = unfiled). Unknown book ids are ignored. */
export function moveBooks(library: Library, bookIds: readonly string[], folderId: string | null): FolderResult {
  if (folderId !== null && !folderOf(library.folders, folderId)) return { library, refused: "missing" };
  const ids = new Set(bookIds);
  return { library: { ...library, books: library.books.map((b) => (ids.has(b.id) ? { ...b, folderId } : b)) } };
}

/**
 * Delete a folder and its subfolders. "keep" (the default) moves every book
 * inside up to the deleted folder's parent; "delete" returns their ids in
 * `doomed` for the caller to remove with their files, and leaves them
 * filed nowhere until then.
 */
export function deleteFolder(library: Library, id: string, books: "keep" | "delete" = "keep"): FolderResult & { doomed: string[] } {
  const folder = folderOf(library.folders, id);
  if (!folder) return { library, refused: "missing", doomed: [] };
  const gone = subtree(library.folders, id);
  const inside = library.books.filter((b) => b.folderId !== null && gone.has(b.folderId));
  const folders = library.folders.filter((f) => !gone.has(f.id));
  if (books === "delete") {
    const doomed = inside.map((b) => b.id);
    const set = new Set(doomed);
    return { library: { ...library, folders, books: library.books.filter((b) => !set.has(b.id)) }, doomed };
  }
  const moved = library.books.map((b) => (b.folderId !== null && gone.has(b.folderId) ? { ...b, folderId: folder.parentId } : b));
  return { library: { ...library, folders, books: moved }, doomed: [] };
}
