import { readFileSync } from "node:fs";

// Use the engine's pinned CFI parser, without changing the application's module type.
const source = readFileSync(new URL("../vendor/foliate-js/epubcfi.js", import.meta.url), "utf8");
const epubcfi = await import(`data:text/javascript,${encodeURIComponent(source)}`);

/** The original reading anchor must remain inside the new visible CFI range. */
export function keptStart(anchorPage, currentPage) {
  if (!anchorPage?.cfi || !currentPage?.cfi) return false;
  // Invalid CFIs must fail the check, even if repeated fixture text looks identical.
  if (![anchorPage.cfi, currentPage.cfi].every((cfi) => typeof cfi === "string" && /^epubcfi\(.+\)$/.test(cfi))) return false;
  try {
    const anchor = epubcfi.collapse(epubcfi.parse(anchorPage.cfi));
    const parsed = epubcfi.parse(currentPage.cfi);
    const start = epubcfi.collapse(parsed);
    const end = epubcfi.collapse(parsed, true);
    // foliate's tolerant parser can return empty/NaN steps instead of throwing.
    const valid = (path) => Array.isArray(path) && path.length > 0 && path.every((steps) =>
      Array.isArray(steps) && steps.length > 0 && steps.every((step) =>
        Number.isInteger(step.index) && step.index >= 0 &&
        (step.offset === undefined || (Number.isInteger(step.offset) && step.offset >= 0))));
    if (![anchor, start, end].every(valid)) return false;
    return epubcfi.compare(start, end) <= 0 && epubcfi.compare(start, anchor) <= 0 && epubcfi.compare(anchor, end) <= 0;
  } catch {
    return false;
  }
}
