/**
 * The reading bookmark (docs/customization-roadmap.md, C7): one return point
 * per book that the reader sets by hand. It is not the last-read position
 * (saved on every move) and not the jump-back history (the Back pill). Only
 * an explicit Set or Remove changes it: nothing here is called from the code
 * that records positions, flow or opens.
 */
import { cleanPosition, type SavedPosition } from "./position.ts";

export type ReadingMark = SavedPosition & {
  /** The chapter the page was in, for "It's now at Chapter 4". */
  chapter: string | null;
  /** The first words of the page. */
  excerpt: string | null;
  setAt: number;
};

export const EXCERPT_LENGTH = 60;

/** The first words of a page: whitespace folded, cut on a word near `max` characters, with an ellipsis when cut. */
export function excerptOf(text: unknown, max = EXCERPT_LENGTH): string | null {
  if (typeof text !== "string") return null;
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length === 0) return null;
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const space = cut.lastIndexOf(" ");
  // Keep a whole word unless that throws away most of the text (one long word).
  const head = space >= max / 2 ? cut.slice(0, space) : cut;
  return `${head.replace(/[\s,;:.–—-]+$/, "")}…`;
}

function label(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const flat = value.replace(/\s+/g, " ").trim();
  return flat.length > 0 ? flat.slice(0, max) : null;
}

/** A stored bookmark, cleaned. Null when it has no place to go to. Never throws. */
export function cleanMark(raw: unknown): ReadingMark | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const position = cleanPosition(value as Partial<Record<keyof SavedPosition, unknown>>);
  if (position.cfi === null && position.sectionIndex === null && position.fraction === null) return null;
  return {
    ...position,
    chapter: label(value.chapter, 200),
    excerpt: label(value.excerpt, EXCERPT_LENGTH + 1),
    setAt: typeof value.setAt === "number" && Number.isFinite(value.setAt) ? value.setAt : 0,
  };
}

/** Where a bookmark points, as a position to open or jump to. */
export function markPosition(mark: ReadingMark): SavedPosition {
  return { cfi: mark.cfi, fraction: mark.fraction, sectionIndex: mark.sectionIndex, sectionFraction: mark.sectionFraction };
}

/** The bookmark already marks this page: setting it again changes nothing. */
export function sameMarkPlace(mark: ReadingMark | null, cfi: string | null): boolean {
  return mark !== null && cfi !== null && mark.cfi === cfi;
}

/** How a bookmark is named in the reader's words: its chapter, else how far in, else nothing. */
export function markPlace(mark: ReadingMark, percent: (value: number) => string): string | null {
  if (mark.chapter) return mark.chapter;
  if (mark.fraction !== null) return percent(Math.round(mark.fraction * 100));
  return null;
}
