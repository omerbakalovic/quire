import { useEffect, useRef } from "react";

import { DOUBLE_TAP_MS, makeTapCounter, type Activation } from "@/settings/bookmark-region";

/**
 * A press handler for a Go-to-bookmark control or region (C7b). With "tap" it
 * goes at once; with "doubleTap" it goes on the second quick tap, and a lone
 * tap calls `onHint` once the double-tap window has passed.
 */
export function useGoTaps(activation: Activation, onGo: (() => void) | undefined, onHint: (() => void) | undefined): () => void {
  const counter = useRef(makeTapCounter(activation));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handlers = useRef({ onGo, onHint });
  handlers.current = { onGo, onHint };
  useEffect(() => {
    counter.current = makeTapCounter(activation);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [activation]);
  return () => {
    const outcome = counter.current.tap(Date.now());
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (outcome === "go") {
      handlers.current.onGo?.();
      return;
    }
    timer.current = setTimeout(() => {
      timer.current = null;
      if (counter.current.settle(Date.now()) === "hint") handlers.current.onHint?.();
    }, DOUBLE_TAP_MS + 10);
  };
}
