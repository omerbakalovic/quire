import type { BOOKMARK_ACTIVATIONS, BOOKMARK_REGIONS } from "./registry.ts";

/**
 * The reading bookmark's Go region and double-tap activation
 * (docs/customization-roadmap.md, C7b). Kept free of React so it can be tested.
 */
export type GoRegion = (typeof BOOKMARK_REGIONS)[number];
export type Activation = (typeof BOOKMARK_ACTIVATIONS)[number];

export type Frame = { left: number; top: number; width: number; height: number };
type Insets = { top: number; bottom: number; left: number; right: number };

/** The corner square is this many times the strip's thickness, so it is easy to find with a thumb. */
const CORNER_SCALE = 2;

/**
 * Where the Go region sits on a screen of `width` x `height` dp, or null when
 * it is off. `size` is the strip's thickness in dp (24 to 48). The region
 * starts below the status bar and stops above the navigation bar, so system
 * gestures keep their edges.
 */
export function goRegionFrame(region: GoRegion, size: number, width: number, height: number, insets: Insets): Frame | null {
  if (region === "none" || !(width > 0) || !(height > 0)) return null;
  const thick = Math.max(24, Math.min(48, Math.round(size)));
  const top = insets.top;
  const right = width - insets.right;
  switch (region) {
    case "topRight": {
      const side = Math.min(thick * CORNER_SCALE, Math.floor(width / 3));
      return { left: right - side, top, width: side, height: side };
    }
    case "topEdge":
      return { left: insets.left, top, width: right - insets.left, height: thick };
    case "rightEdge":
      return { left: right - thick, top, width: thick, height: Math.max(0, height - insets.top - insets.bottom) };
  }
  return null;
}

/** Two taps closer together than this are a double tap. */
export const DOUBLE_TAP_MS = 320;

export type TapOutcome = "go" | "hint" | "wait";

/**
 * Counts taps on a Go control or region. With "tap", every tap goes. With
 * "doubleTap", a second tap within DOUBLE_TAP_MS goes; a first tap waits, and
 * a lone tap (one that no second tap followed) earns the hint, which the
 * caller shows once the window has passed via `settle`.
 */
export function makeTapCounter(activation: Activation) {
  let last = -Infinity;
  return {
    tap(now: number): TapOutcome {
      if (activation === "tap") return "go";
      if (now - last <= DOUBLE_TAP_MS) {
        last = -Infinity;
        return "go";
      }
      last = now;
      return "wait";
    },
    /** After a "wait": "hint" when no second tap came within the window, else null (it went). */
    settle(now: number): TapOutcome | null {
      if (last === -Infinity) return null;
      if (now - last < DOUBLE_TAP_MS) return null;
      last = -Infinity;
      return "hint";
    },
  };
}
