"use client";

import { useCallback, useEffect, useRef, useState } from "react";

let clockOffset = 0;
let bestRtt = Infinity;

/** Server time estimate, so every phone shows the same countdown. */
export function serverNow() {
  return Date.now() + clockOffset;
}

export async function api<T = unknown>(
  path: string,
  init: RequestInit & { pin?: string } = {},
): Promise<{ ok: boolean; status: number; data: T }> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (init.pin) headers["x-host-pin"] = init.pin;
  const t0 = Date.now();
  const res = await fetch(path, { ...init, headers, cache: "no-store" });
  const t1 = Date.now();
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  const now = (data as { now?: number } | null)?.now;
  if (typeof now === "number") {
    const rtt = t1 - t0;
    // Keep the offset from the fastest round-trip seen; slowly forget so drift is tolerated.
    bestRtt = Math.min(bestRtt * 1.02 + 1, Infinity);
    if (rtt <= bestRtt) {
      bestRtt = rtt;
      clockOffset = now - (t0 + t1) / 2;
    }
  }
  return { ok: res.ok, status: res.status, data: data as T };
}

/** Polls `fn` every `interval(state)` ms; polls immediately when the tab becomes visible again. */
export function usePoll<T>(fn: () => Promise<T | null>, interval: (s: T | null) => number, enabled = true) {
  const [state, setState] = useState<T | null>(null);
  const [online, setOnline] = useState(true);
  const fnRef = useRef(fn);
  const intRef = useRef(interval);
  fnRef.current = fn;
  intRef.current = interval;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const running = useRef(false);
  const stateRef = useRef<T | null>(null);
  const fails = useRef(0);

  const tick = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    if (timer.current) clearTimeout(timer.current);
    try {
      const s = await fnRef.current();
      if (s !== null) {
        stateRef.current = s;
        setState(s);
      }
      fails.current = 0;
      setOnline(true);
    } catch {
      fails.current++;
      if (fails.current >= 2) setOnline(false);
    } finally {
      running.current = false;
      const base = intRef.current(stateRef.current);
      const wait = fails.current ? Math.min(4000, 800 * fails.current) : base + Math.random() * 200;
      timer.current = setTimeout(tick, wait);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    tick();
    const onVis = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("online", onVis);
    window.addEventListener("focus", onVis);
    return () => {
      if (timer.current) clearTimeout(timer.current);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("online", onVis);
      window.removeEventListener("focus", onVis);
    };
  }, [enabled, tick]);

  return { state, setState, online, refresh: tick };
}

/** Re-renders every `ms` so countdowns stay live. */
export function useNow(ms = 200) {
  const [now, setNow] = useState(() => serverNow());
  useEffect(() => {
    const id = setInterval(() => setNow(serverNow()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

/** Keeps the phone screen awake while playing, where supported. */
export function useWakeLock() {
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } };
    const req = async () => {
      try {
        if (nav.wakeLock && document.visibilityState === "visible") lock = await nav.wakeLock.request("screen");
      } catch {
        /* not allowed; fine */
      }
    };
    req();
    document.addEventListener("visibilitychange", req);
    return () => {
      document.removeEventListener("visibilitychange", req);
      lock?.release().catch(() => {});
    };
  }, []);
}
