"use client";

import { useEffect, useRef, useState } from "react";
import { apiRetry } from "@/lib/client";
import { REACT_COOLDOWN_MS, REACTIONS } from "@/lib/types";

interface Floater {
  id: string;
  emoji: string;
  x: number;
  dur: number;
}

function useFloaters() {
  const [items, setItems] = useState<Floater[]>([]);
  const add = (emoji: string, key: string) => {
    const f = { id: key, emoji, x: 5 + Math.random() * 90, dur: 2.4 + Math.random() * 1.2 };
    setItems((cur) => [...cur.slice(-40), f]);
    setTimeout(() => setItems((cur) => cur.filter((c) => c.id !== f.id)), f.dur * 1000 + 100);
  };
  return { items, add };
}

function FloatLayer({ items, className }: { items: Floater[]; className: string }) {
  return (
    <div className={className} aria-hidden>
      {items.map((f) => (
        <span key={f.id} className="floater" style={{ left: `${f.x}%`, animationDuration: `${f.dur}s` }}>
          {f.emoji}
        </span>
      ))}
    </div>
  );
}

/** Phone: tap an emoji; it floats locally right away and is sent to the host screen. */
export function ReactionBar({ pid, token }: { pid: string; token: string }) {
  const { items, add } = useFloaters();
  const last = useRef(0);
  const seq = useRef(0);
  const send = (emoji: string) => {
    const now = Date.now();
    if (now - last.current < REACT_COOLDOWN_MS) return;
    last.current = now;
    navigator.vibrate?.(15);
    add(emoji, `l${++seq.current}`);
    apiRetry("/api/react", { method: "POST", body: JSON.stringify({ pid, token, emoji }) }, { tries: 3, baseMs: 1000 }).catch(
      () => {},
    );
  };
  return (
    <>
      <FloatLayer items={items} className="float-layer phone" />
      <div className="reaction-bar">
        {REACTIONS.map((e) => (
          <button key={e} className="reaction-btn" onClick={() => send(e)} aria-label={e}>
            {e}
          </button>
        ))}
      </div>
    </>
  );
}

/** Host: floats every reaction that arrives with the host state poll. */
export function HostReactions({ incoming }: { incoming: { id: number; emoji: string }[] }) {
  const { items, add } = useFloaters();
  const seen = useRef(new Set<number>());
  useEffect(() => {
    incoming.forEach((r, i) => {
      if (seen.current.has(r.id)) return;
      seen.current.add(r.id);
      // Spread a poll's batch over its interval so bursts look continuous.
      setTimeout(() => add(r.emoji, `h${r.id}`), i * (600 / Math.max(1, incoming.length)));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incoming]);
  return <FloatLayer items={items} className="float-layer host" />;
}
