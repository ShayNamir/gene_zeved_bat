"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import QRCode from "qrcode";
import { HostGate } from "@/components/HostGate";
import { colorFor, Shape } from "@/components/shapes";
import { Confetti } from "@/components/Confetti";
import { api, useNow, usePoll } from "@/lib/client";
import { setSoundEnabled, sfx } from "@/lib/sound";
import type { Phase, Results, Snapshot } from "@/lib/types";

interface HState {
  now: number;
  epoch: string;
  phase: Phase;
  q_index: number;
  q_total: number;
  current: Snapshot | null;
  starts_at: number;
  deadline: number;
  results: Results | null;
  version: number;
  players: number;
  answered: number;
  names: { id: string; name: string }[];
  questionCount: number;
}

export default function HostPage() {
  return <HostGate>{(pin, logout) => <HostGame pin={pin} logout={logout} />}</HostGate>;
}

function HostGame({ pin, logout }: { pin: string; logout: () => void }) {
  const [sound, setSound] = useState(false);
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState(false);
  const now = useNow(100);

  const { state, setState } = usePoll<HState>(
    async () => {
      const r = await api<HState>("/api/host/state", { pin });
      if (r.status === 401) {
        logout();
        return null;
      }
      if (!r.ok) throw new Error("bad");
      return r.data;
    },
    () => 700,
  );

  const act = async (action: string, extra: Record<string, unknown> = {}) => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await api<HState>("/api/host/action", {
        method: "POST",
        pin,
        body: JSON.stringify({ action, ...extra }),
      });
      if (r.ok && r.data) setState(r.data);
    } finally {
      setBusy(false);
    }
  };
  const next = () => state && act("next", { q: state.q_index, phase: state.phase });

  const nextRef = useRef(next);
  nextRef.current = next;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      if (e.key === " " || e.key === "Enter" || e.key === "ArrowLeft") {
        e.preventDefault();
        nextRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Sound cues on phase changes.
  const prev = useRef<{ phase?: Phase; q?: number; players?: number; tick?: number }>({});
  useEffect(() => {
    if (!state) return;
    const p = prev.current;
    if (p.phase !== state.phase || p.q !== state.q_index) {
      if (state.phase === "question") sfx.start();
      if (state.phase === "reveal") sfx.reveal();
      if (state.phase === "podium") sfx.fanfare();
    }
    if (state.phase === "lobby" && p.players !== undefined && state.players > p.players) sfx.join();
    prev.current = { ...p, phase: state.phase, q: state.q_index, players: state.players };
  }, [state]);
  useEffect(() => {
    if (!state || state.phase !== "question" || now < state.starts_at) return;
    const left = Math.ceil((state.deadline - now) / 1000);
    if (left <= 5 && left > 0 && prev.current.tick !== left) {
      prev.current.tick = left;
      sfx.tick();
    }
  }, [now, state]);

  const toggleSound = () => {
    setSoundEnabled(!sound);
    setSound(!sound);
  };

  if (!state) {
    return (
      <main className="host-screen center">
        <div className="spinner" />
      </main>
    );
  }

  const toolbar = (
    <div className="host-toolbar">
      <button className="icon-btn" onClick={toggleSound} title="צלילים">
        {sound ? "🔊" : "🔇"}
      </button>
      <button className="icon-btn" onClick={() => setMenu(!menu)} title="תפריט">
        ⚙️
      </button>
      {menu && (
        <div className="host-menu pop-in" onMouseLeave={() => setMenu(false)}>
          <Link href="/host/editor">✏️ עריכת שאלות</Link>
          <button onClick={() => document.documentElement.requestFullscreen?.().catch(() => {})}>⛶ מסך מלא</button>
          {state.phase !== "lobby" && state.phase !== "podium" && (
            <button onClick={() => confirm("לסיים את המשחק ולעבור לפודיום?") && act("podium")}>🏁 סיום ופודיום</button>
          )}
          <button onClick={() => confirm("להתחיל משחק חדש עם אותם שחקנים? הניקוד יתאפס.") && act("restart")}>
            🔁 משחק חדש (אותם שחקנים)
          </button>
          <button onClick={() => confirm("איפוס מלא: כל השחקנים יוסרו. להמשיך?") && act("reset")}>🗑️ איפוס מלא</button>
          <button onClick={logout}>🚪 יציאה</button>
        </div>
      )}
    </div>
  );

  let content: React.ReactNode;
  switch (state.phase) {
    case "lobby":
      content = <Lobby state={state} onStart={next} onKick={(id) => act("kick", { id })} busy={busy} />;
      break;
    case "question":
      content = <QuestionView state={state} now={now} onSkip={next} />;
      break;
    case "reveal":
      content = <Reveal state={state} onNext={next} />;
      break;
    case "leaderboard":
      content = <Leaderboard state={state} onNext={next} />;
      break;
    case "podium":
      content = <Podium state={state} onRestart={() => confirm("משחק חדש עם אותם שחקנים?") && act("restart")} />;
      break;
  }

  return (
    <main className={`host-screen host-${state.phase}`}>
      {toolbar}
      {content}
    </main>
  );
}

function Lobby({
  state,
  onStart,
  onKick,
  busy,
}: {
  state: HState;
  onStart: () => void;
  onKick: (id: string) => void;
  busy: boolean;
}) {
  const [qr, setQr] = useState("");
  const [origin, setOrigin] = useState("");
  useEffect(() => {
    const o = window.location.origin;
    setOrigin(o);
    QRCode.toString(o + "/", { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#2b0f4c" } }).then(setQr);
  }, []);
  const shortUrl = origin.replace(/^https?:\/\//, "");

  return (
    <div className="lobby">
      <div className="lobby-top">
        <div className="qr-card pop-in">
          <div className="qr" dangerouslySetInnerHTML={{ __html: qr }} />
        </div>
        <div className="lobby-info">
          <h1 className="title-xl">
            <span className="title-small">החידון של</span>
            זבד הבת של גפן 🍇
          </h1>
          <p className="lobby-instr">סרקו את הקוד או היכנסו לכתובת:</p>
          <div className="join-url" dir="ltr">
            {shortUrl}
          </div>
          <div className="lobby-actions">
            <div className="player-count">
              <span className="count-num">{state.players}</span>
              <span>משתתפים</span>
            </div>
            <button
              className="btn btn-primary btn-xl"
              onClick={onStart}
              disabled={busy || state.questionCount === 0}
            >
              {state.questionCount === 0 ? "אין שאלות" : "התחלה ▶"}
            </button>
          </div>
        </div>
      </div>
      <div className="name-cloud">
        {state.names.length === 0 && <p className="muted big-muted">מחכים למשתתפים...</p>}
        {state.names.map((n) => (
          <button
            key={n.id}
            className="name-chip pop-in"
            title="לחצו כדי להסיר"
            onClick={() => confirm(`להסיר את "${n.name}" מהמשחק?`) && onKick(n.id)}
          >
            {n.name}
          </button>
        ))}
      </div>
    </div>
  );
}

function QuestionHeader({ state }: { state: HState }) {
  const cur = state.current!;
  return (
    <div className="q-header">
      <span className="chip">
        שאלה {state.q_index + 1} מתוך {state.q_total}
      </span>
      {cur.type === "poll" && <span className="chip poll-chip">הצבעה משפחתית 🗳️</span>}
      {cur.type === "tf" && <span className="chip">נכון / לא נכון</span>}
    </div>
  );
}

function QuestionView({ state, now, onSkip }: { state: HState; now: number; onSkip: () => void }) {
  const cur = state.current!;
  const intro = now < state.starts_at;
  if (intro) {
    const total = 4000;
    const pct = Math.min(100, Math.max(0, 100 - ((state.starts_at - now) / total) * 100));
    return (
      <div className="q-intro">
        <QuestionHeader state={state} />
        <h1 className="q-intro-text pop-in">{cur.text}</h1>
        <div className="intro-bar">
          <div style={{ width: `${pct}%` }} />
        </div>
      </div>
    );
  }
  const leftMs = Math.max(0, state.deadline - now);
  const left = Math.ceil(leftMs / 1000);
  const frac = leftMs / (cur.timeLimit * 1000);
  return (
    <div className="q-live">
      <QuestionHeader state={state} />
      <h1 className="q-text">{cur.text}</h1>
      <div className="q-middle">
        <div className={`timer-ring ${left <= 5 ? "urgent" : ""}`}>
          <svg viewBox="0 0 100 100">
            <circle cx="50" cy="50" r="44" className="ring-bg" />
            <circle
              cx="50"
              cy="50"
              r="44"
              className="ring-fg"
              strokeDasharray={2 * Math.PI * 44}
              strokeDashoffset={2 * Math.PI * 44 * (1 - frac)}
            />
          </svg>
          <span>{left}</span>
        </div>
        <div className="q-image">
          {cur.imageUrl ? <img src={cur.imageUrl} alt="" /> : <div className="q-image-placeholder">🍇</div>}
        </div>
        <div className="answered-box">
          <span className="count-num">{state.answered}</span>
          <span>ענו מתוך {state.players}</span>
          <button className="btn btn-light" onClick={onSkip}>
            סיום עכשיו ⏭
          </button>
        </div>
      </div>
      <AnswerTiles cur={cur} />
    </div>
  );
}

function AnswerTiles({ cur, reveal }: { cur: Snapshot; reveal?: boolean }) {
  return (
    <div className={`tiles n${cur.answers.length}`}>
      {cur.answers.map((a, i) => {
        const isCorrect = cur.correct.includes(i);
        const dim = reveal && cur.type !== "poll" && !isCorrect;
        return (
          <div key={i} className={`tile ${dim ? "dim" : ""}`} style={{ background: colorFor(cur.type, i) }}>
            <Shape index={i} type={cur.type} size={44} />
            <span className="tile-text">{a}</span>
            {reveal && isCorrect && <span className="tile-check">✔</span>}
          </div>
        );
      })}
    </div>
  );
}

function Reveal({ state, onNext }: { state: HState; onNext: () => void }) {
  const cur = state.current!;
  const r = state.results;
  const dist = r?.distribution ?? cur.answers.map(() => 0);
  const max = Math.max(1, ...dist);
  const isPoll = cur.type === "poll";
  const winner = isPoll ? dist.indexOf(Math.max(...dist)) : -1;
  return (
    <div className="reveal">
      <QuestionHeader state={state} />
      <h1 className="q-text">{cur.text}</h1>
      <div className="bars">
        {dist.map((n, i) => (
          <div key={i} className={`bar-col ${!isPoll && !cur.correct.includes(i) ? "dim" : ""}`}>
            <div className="bar-num">{n}</div>
            <div className="bar" style={{ height: `${(n / max) * 100}%`, background: colorFor(cur.type, i) }} />
            <div className="bar-label" style={{ background: colorFor(cur.type, i) }}>
              <Shape index={i} type={cur.type} size={24} />
              {!isPoll && cur.correct.includes(i) && <span>✔</span>}
              {isPoll && winner === i && max > 0 && dist[i] > 0 && <span>👑</span>}
            </div>
          </div>
        ))}
      </div>
      <AnswerTiles cur={cur} reveal />
      <div className="reveal-footer">
        <span className="muted">
          {isPoll ? `${r?.answered ?? 0} הצביעו` : `${r?.correctCount ?? 0} מתוך ${r?.players ?? state.players} צדקו`}
        </span>
        <button className="btn btn-primary btn-xl" onClick={onNext}>
          {state.q_index + 1 >= state.q_total ? "לפודיום 🏆" : "טבלת המובילים ◀"}
        </button>
      </div>
    </div>
  );
}

function Leaderboard({ state, onNext }: { state: HState; onNext: () => void }) {
  const top = state.results?.top ?? [];
  return (
    <div className="leaderboard">
      <h1 className="title-xl">טבלת המובילים</h1>
      <ol className="lb-list">
        {top.map((p, i) => {
          const moved = p.prevRank ? p.prevRank - p.rank : 0;
          return (
            <li key={p.id} className="lb-row slide-in" style={{ animationDelay: `${i * 90}ms` }}>
              <span className="lb-rank">{p.rank}</span>
              <span className="lb-name">{p.name}</span>
              {moved > 0 && <span className="lb-up">▲{moved}</span>}
              {p.lastPoints > 0 && (
                <span className="lb-plus" dir="ltr">
                  +{p.lastPoints}
                </span>
              )}
              <span className="lb-score">{p.score.toLocaleString("he-IL")}</span>
            </li>
          );
        })}
        {top.length === 0 && <p className="muted">אין עדיין משתתפים</p>}
      </ol>
      <div className="reveal-footer">
        <span className="muted">
          אחרי שאלה {state.q_index + 1} מתוך {state.q_total}
        </span>
        <button className="btn btn-primary btn-xl" onClick={onNext}>
          לשאלה הבאה ◀
        </button>
      </div>
    </div>
  );
}

function Podium({ state, onRestart }: { state: HState; onRestart: () => void }) {
  const top = state.results?.top ?? [];
  const order = [1, 0, 2];
  const [stage, setStage] = useState(0);
  useEffect(() => {
    const ts = [setTimeout(() => setStage(1), 600), setTimeout(() => setStage(2), 1600), setTimeout(() => setStage(3), 2800)];
    return () => ts.forEach(clearTimeout);
  }, []);
  return (
    <div className="podium-screen">
      {stage >= 3 && <Confetti />}
      <h1 className="title-xl">🏆 הזוכים 🏆</h1>
      <div className="podium">
        {order.map((idx) => {
          const p = top[idx];
          const shown = (idx === 2 && stage >= 1) || (idx === 1 && stage >= 2) || (idx === 0 && stage >= 3);
          return (
            <div key={idx} className={`podium-col place-${idx + 1} ${shown ? "shown" : ""}`}>
              <div className="podium-name">{p ? p.name : ""}</div>
              <div className="podium-score">{p ? p.score.toLocaleString("he-IL") : ""}</div>
              <div className="podium-block">
                <span>{idx === 0 ? "🥇" : idx === 1 ? "🥈" : "🥉"}</span>
              </div>
            </div>
          );
        })}
      </div>
      {top.length > 3 && stage >= 3 && (
        <div className="runners-up pop-in">
          {top.slice(3, 5).map((p) => (
            <span key={p.id} className="chip">
              {p.rank}. {p.name} · {p.score.toLocaleString("he-IL")}
            </span>
          ))}
        </div>
      )}
      <div className="podium-footer">
        <span className="thanks">תודה שחגגתם איתנו! 💗</span>
        <button className="btn btn-ghost" onClick={onRestart}>
          משחק חדש
        </button>
      </div>
    </div>
  );
}
