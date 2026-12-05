"use client";

import { useCallback, useEffect, useRef, useState } from "react";

let clockOffset = 0;
let bestRtt = Infinity;

/** Server time estimate, so every phone shows the same countdown. */
export function serverNow() {
  return Date.now() + clockOffset;
}

export type ApiResult<T> = { ok: boolean; status: number; data: T; retryAfter: number };

/** The host platform answers 429 (rate limit) or 503 (at capacity) when overloaded. */
export const isBusy = (status: number) => status === 429 || status === 503;

/** Thrown by poll functions so `usePoll` can back off, honoring the server's retry-after. */
export class PollError extends Error {
  constructor(
    public status: number,
    public retryAfter = 0,
  ) {
    super(`poll failed: ${status}`);
  }
}

const jitter = (ms: number) => ms * (0.7 + Math.random() * 0.6);

function backoffMs(attempt: number, baseMs: number, maxMs: number, retryAfter = 0) {
  return Math.min(maxMs, Math.max(retryAfter, jitter(baseMs * 2 ** attempt)));
}

/**
 * Like `api`, but retries on 429/503 and network errors with exponential backoff and jitter.
 * Only for requests the server treats as idempotent or harmless to repeat.
 */
export async function apiRetry<T = unknown>(
  path: string,
  init: RequestInit & { pin?: string } = {},
  { tries = 5, baseMs = 500, maxMs = 8000 } = {},
): Promise<ApiResult<T>> {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await api<T>(path, init);
      if (!isBusy(r.status) || attempt >= tries - 1) return r;
      await new Promise((res) => setTimeout(res, backoffMs(attempt, baseMs, maxMs, r.retryAfter)));
    } catch (e) {
      if (attempt >= tries - 1) throw e;
      await new Promise((res) => setTimeout(res, backoffMs(attempt, baseMs, maxMs)));
    }
  }
}

export async function api<T = unknown>(
  path: string,
  init: RequestInit & { pin?: string } = {},
): Promise<ApiResult<T>> {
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
  const ra = Number(res.headers.get("retry-after"));
  return { ok: res.ok, status: res.status, data: data as T, retryAfter: Number.isFinite(ra) && ra > 0 ? ra * 1000 : 0 };
}

/**
 * Poll interval during a question: `base`, or sooner if the timer runs out first, so results show
 * right away. The server closes a question 300ms after its deadline; the jitter spreads ~80 phones
 * over most of a second so they don't hit the host's rate limit at the same instant.
 */
export function untilClose(deadline: number, base: number) {
  const left = deadline + 300 - serverNow();
  return left > 0 && left < base ? left + 300 + Math.random() * 800 : base;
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
  const retryAfter = useRef(0);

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
      retryAfter.current = 0;
      setOnline(true);
    } catch (e) {
      fails.current++;
      retryAfter.current = e instanceof PollError ? e.retryAfter : 0;
      if (fails.current >= 3) setOnline(false);
    } finally {
      running.current = false;
      const base = intRef.current(stateRef.current);
      const wait = fails.current
        ? backoffMs(fails.current - 1, 1500, 8000, retryAfter.current)
        : base + Math.random() * 200;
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
