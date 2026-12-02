import assert from "node:assert/strict";
import { test } from "node:test";

import { emptyCustomization, type Customization } from "./customization.ts";
import { EMPTY_HISTORY, GROUP_MS, MAX_STEPS, popStep, recordChange } from "./undo.ts";

const withSize = (size: number): Customization => ({ ...emptyCustomization(), global: { "type.fontSize": size } });

test("each change is a step, undone newest first", () => {
  let history = EMPTY_HISTORY;
  history = recordChange(history, withSize(100), withSize(110), 1000);
  history = recordChange(history, withSize(110), withSize(120), 1000 + GROUP_MS * 2);
  const first = popStep(history)!;
  assert.deepEqual(first.to.global, { "type.fontSize": 110 });
  const second = popStep(first.history)!;
  assert.deepEqual(second.to.global, { "type.fontSize": 100 });
  assert.equal(popStep(second.history), null);
});

test("a slider drag is one step, back to where it started", () => {
  let history = EMPTY_HISTORY;
  for (let i = 0; i < 20; i++) history = recordChange(history, withSize(100 + i), withSize(101 + i), 5000 + i * 50);
  assert.equal(history.steps.length, 1);
  assert.deepEqual(popStep(history)!.to.global, { "type.fontSize": 100 });
});

test("theme and font edits alone are not steps, and history is capped", () => {
  const before = emptyCustomization();
  const after = { ...before, recentColours: ["#123456"] };
  assert.equal(recordChange(EMPTY_HISTORY, before, after, 1), EMPTY_HISTORY);
  let history = EMPTY_HISTORY;
  for (let i = 0; i < MAX_STEPS + 10; i++) history = recordChange(history, withSize(60 + i), withSize(61 + i), i * GROUP_MS * 2);
  assert.equal(history.steps.length, MAX_STEPS);
  assert.deepEqual(history.steps[0].global, { "type.fontSize": 70 }, "the oldest steps go first");
});
