import assert from "node:assert/strict";
import { test } from "node:test";

import { DOUBLE_TAP_MS, goRegionFrame, makeTapCounter } from "./bookmark-region.ts";
import { bandsOf, slotElements, splitAtRibbon } from "./layout.ts";
import { available, draftFrom } from "./bar-editor.ts";
import { resolve } from "./layers.ts";

const insets = { top: 30, bottom: 20, left: 0, right: 0 };

test("the Go region is off by default and sits inside the system bars", () => {
  assert.equal(goRegionFrame("none", 32, 400, 800, insets), null);
  assert.deepEqual(goRegionFrame("topEdge", 32, 400, 800, insets), { left: 0, top: 30, width: 400, height: 32 });
  assert.deepEqual(goRegionFrame("rightEdge", 32, 400, 800, insets), { left: 368, top: 30, width: 32, height: 750 });
  assert.deepEqual(goRegionFrame("topRight", 32, 400, 800, insets), { left: 336, top: 30, width: 64, height: 64 });
});

test("the Go region's size is clamped to 24 to 48 dp, and a corner never takes more than a third of the width", () => {
  assert.equal(goRegionFrame("topEdge", 10, 400, 800, insets)?.height, 24);
  assert.equal(goRegionFrame("topEdge", 90, 400, 800, insets)?.height, 48);
  assert.equal(goRegionFrame("topRight", 48, 240, 800, insets)?.width, 80);
  assert.equal(goRegionFrame("topEdge", 32, 0, 800, insets), null);
});

test("a single tap goes at once with tap activation", () => {
  const counter = makeTapCounter("tap");
  assert.equal(counter.tap(0), "go");
  assert.equal(counter.tap(10), "go");
  assert.equal(counter.settle(1000), null);
});

test("double tap: two quick taps go, a lone tap earns the hint, slow taps never go", () => {
  const counter = makeTapCounter("doubleTap");
  assert.equal(counter.tap(0), "wait");
  assert.equal(counter.tap(DOUBLE_TAP_MS - 1), "go");
  assert.equal(counter.settle(DOUBLE_TAP_MS + 50), null);

  assert.equal(counter.tap(5000), "wait");
  assert.equal(counter.settle(5000 + DOUBLE_TAP_MS - 1), null);
  assert.equal(counter.settle(5000 + DOUBLE_TAP_MS), "hint");
  assert.equal(counter.settle(5000 + DOUBLE_TAP_MS * 2), null);

  assert.equal(counter.tap(9000), "wait");
  assert.equal(counter.tap(9000 + DOUBLE_TAP_MS + 1), "wait");
  // A third quick tap after a go starts over.
  assert.equal(counter.tap(9000 + DOUBLE_TAP_MS + 2), "go");
  assert.equal(counter.tap(9000 + DOUBLE_TAP_MS + 3), "wait");
});

test("the ribbon element draws and takes band room only while the bookmark is on", () => {
  const off = resolve({ global: { "layout.header.right": ["bookmarkRibbon"] } });
  assert.deepEqual(slotElements(off, "layout.header.right"), []);
  assert.equal(bandsOf(off).top, false);
  const on = resolve({ global: { "layout.header.right": ["chapter", "bookmarkRibbon"], "bookmark.enabled": true } });
  assert.deepEqual(slotElements(on, "layout.header.right"), ["chapter", "bookmarkRibbon"]);
  assert.equal(bandsOf(on).top, true);
});

test("a slot splits around the ribbon, keeping its order", () => {
  assert.deepEqual(splitAtRibbon(["title", "bookmarkRibbon", "clock"]), { before: ["title"], ribbon: true, after: ["clock"] });
  assert.deepEqual(splitAtRibbon(["bookmarkRibbon"]), { before: [], ribbon: true, after: [] });
  assert.deepEqual(splitAtRibbon(["page"]), { before: ["page"], ribbon: false, after: [] });
});

test("the bar editor offers the ribbon only while the bookmark is on", () => {
  const draft = draftFrom(resolve({}));
  assert.ok(available(draft, "header", true).includes("bookmarkRibbon"));
  assert.ok(!available(draft, "header", false).includes("bookmarkRibbon"));
});
