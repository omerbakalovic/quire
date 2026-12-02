import { changedSince, type Customization } from "./customization.ts";

/**
 * Undo in Reading Look (Omer, 2026-12-02): every change made while the editor
 * is open can be stepped back one at a time. A step is the whole reading look
 * as it was before the change; quick runs of changes (a slider being dragged,
 * a colour being picked) make one step. Themes and fonts are kept by their own
 * editors, so a step restores the layers, the profiles and the active profile
 * (revertTo), as Revert does.
 */
export type UndoHistory = { steps: readonly Customization[]; lastAt: number };

export const EMPTY_HISTORY: UndoHistory = { steps: [], lastAt: 0 };
/** Changes closer together than this are one step. */
export const GROUP_MS = 800;
export const MAX_STEPS = 50;

/** Record a change from `before` to `after`. Nothing is recorded when the reading look itself didn't change. */
export function recordChange(history: UndoHistory, before: Customization, after: Customization, now: number): UndoHistory {
  if (!changedSince(after, before)) return history;
  if (history.steps.length > 0 && now - history.lastAt < GROUP_MS) return { ...history, lastAt: now };
  const steps = [...history.steps, before];
  return { steps: steps.length > MAX_STEPS ? steps.slice(steps.length - MAX_STEPS) : steps, lastAt: now };
}

/** The look to go back to, and the history without it. Null when there is nothing to undo. */
export function popStep(history: UndoHistory): { to: Customization; history: UndoHistory } | null {
  if (history.steps.length === 0) return null;
  return { to: history.steps[history.steps.length - 1], history: { steps: history.steps.slice(0, -1), lastAt: 0 } };
}
