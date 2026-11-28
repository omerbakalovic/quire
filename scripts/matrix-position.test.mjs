import assert from "node:assert/strict";
import { test } from "node:test";
import { keptStart } from "./matrix-position.mjs";

const page = (start, end, spine = 2) => ({ cfi: `epubcfi(/6/${spine}!/4/2,/1:${start},/1:${end})`, text: "Repeated fixture text" });

test("a series of size changes checks the retained original anchor, not successive page starts", () => {
  const original = page(100, 200);
  const at110 = page(80, 150);
  const at120 = page(90, 140);
  assert.equal(keptStart(original, at110), true);
  assert.equal(keptStart(original, at120), true);
  // The new page can start later than the 110% landing page without losing the reader's place.
  assert.equal(keptStart(at110, at120), false);
});

test("a heading jump, a different chapter, or missing/invalid CFI cannot pass on repeated text", () => {
  const original = page(100, 200);
  assert.equal(keptStart(original, page(0, 50)), false);
  assert.equal(keptStart(original, page(100, 200, 4)), false);
  assert.equal(keptStart(original, { text: original.text }), false);
  assert.equal(keptStart(original, { cfi: "broken", text: original.text }), false);
  assert.equal(keptStart({ cfi: "epubcfi(broken)" }, page(0, 100)), false);
  assert.equal(keptStart({ cfi: "epubcfi(broken)" }, { cfi: "epubcfi(broken)" }), false);
  assert.equal(keptStart(original, page(200, 50)), false);
});

test("the retained anchor can sit at either visible boundary", () => {
  assert.equal(keptStart(page(100, 200), page(50, 100)), true);
  assert.equal(keptStart(page(100, 200), page(100, 150)), true);
});
