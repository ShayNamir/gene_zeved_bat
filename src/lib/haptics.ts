"use client";

import { useEffect, useRef } from "react";

/** Short vibration when a question's result appears on the phone (no sounds on phones). */
export function useResultHaptics(phase: string | undefined, q: number | undefined, correct: boolean | null | undefined) {
  const done = useRef<number | null>(null);
  useEffect(() => {
    if (phase !== "reveal" || q == null || done.current === q) return;
    done.current = q;
    if (correct == null) return;
    try {
      navigator.vibrate?.(correct ? [60, 50, 60] : [250]);
    } catch {
      /* unsupported */
    }
  }, [phase, q, correct]);
}
