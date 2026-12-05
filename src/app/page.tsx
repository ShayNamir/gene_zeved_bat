"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, apiRetry, PollError, untilClose, useNow, usePoll, useWakeLock } from "@/lib/client";
import { useResultHaptics } from "@/lib/haptics";
import { colorFor, Shape } from "@/components/shapes";
import { formatSlider, PRIZE_TEXT, snapToStep, type SliderSpec } from "@/lib/types";
import { ReactionBar } from "@/components/Reactions";
import {
  LOBBY_LINES,
  personalTitle,
  pick,
  STREAK_3,
  STREAK_4_PLUS,
  WAITING_LINES,
  WRONG_QUIPS,
  type FinalStats,
} from "@/lib/humor";

interface Identity {
  pid: string;
  token: string;
  name: string;
  epoch: string;
  renamedFrom?: string;
}

interface PState {
  now: number;
  epoch: string;
  phase: "lobby" | "question" | "reveal" | "leaderboard" | "podium";
  q: number;
  total: number;
  startsAt: number;
  deadline: number;
  current: { type: string; text: string; answers: string[]; timeLimit: number; correct: number[]; slider: SliderView | null } | null;
  players: number;
  me: { name: string; score: number; streak: number; lastPoints: number; rank: number; stats: FinalStats | null } | null;
  answer: { choice: number; correct: boolean | null; points: number | null; value: number | null } | null;
}

type SliderView = Omit<SliderSpec, "answer"> & { answer: number | null };

const KEY = "zeved-quiz-player";

function loadIdentity(): Identity | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Identity) : null;
  } catch {
    return null;
  }
}

export default function PlayerPage() {
  const [ready, setReady] = useState(false);
  const [id, setId] = useState<Identity | null>(null);
  const [lastName, setLastName] = useState("");

  useEffect(() => {
    const saved = loadIdentity();
    setId(saved);
    setLastName(saved?.name ?? localStorage.getItem(KEY + "-name") ?? "");
    setReady(true);
  }, []);

  const onJoined = (ident: Identity) => {
    localStorage.setItem(KEY, JSON.stringify(ident));
    localStorage.setItem(KEY + "-name", ident.name);
    setId(ident);
  };
  const onLost = useCallback(() => {
    localStorage.removeItem(KEY);
    setId(null);
  }, []);

  if (!ready) return <main className="player-screen" />;
  if (!id) return <JoinForm initialName={lastName} onJoined={onJoined} />;
  return <Game ident={id} onLost={onLost} />;
}

function JoinForm({ initialName, onJoined }: { initialName: string; onJoined: (i: Identity) => void }) {
  const [name, setName] = useState(initialName);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      type JoinRes = { ok: boolean; id: string; token: string; name: string; epoch: string; error?: string; suggestion?: string };
      const join = (n: string) =>
        apiRetry<JoinRes>("/api/join", { method: "POST", body: JSON.stringify({ name: n }) }, { tries: 5, baseMs: 800 });
      let r = await join(name);
      const taken = !r.data?.ok && !!r.data?.suggestion;
      // A taken nickname joins straight away under the server's suggestion (retry in case it was just taken too).
      for (let i = 0; i < 3 && !r.data?.ok && r.data?.suggestion; i++) r = await join(r.data.suggestion);
      if (r.data?.ok) {
        const renamed = taken ? name.trim() : undefined;
        onJoined({ pid: r.data.id, token: r.data.token, name: r.data.name, epoch: r.data.epoch, renamedFrom: renamed });
      } else {
        setError(r.data?.error ?? "משהו השתבש, נסו שוב");
        if (r.data?.suggestion) setName(r.data.suggestion);
      }
    } catch {
      setError("אין חיבור לאינטרנט, נסו שוב");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="player-screen join">
      <div className="join-card pop-in">
        <div className="logo-badge">🍇</div>
        <p className="join-kicker">החידון של</p>
        <h1>זבד הבת של גפן</h1>
        <p className="muted">בחרו כינוי והצטרפו למשחק</p>
        <form onSubmit={submit}>
          <input
            className="name-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={16}
            placeholder="הכינוי שלכם"
            autoComplete="nickname"
            enterKeyHint="go"
            aria-label="כינוי"
          />
          {error && <div className="form-error">{error}</div>}
          <button className="btn btn-primary btn-big" disabled={busy || !name.trim()}>
            {busy ? "מצטרפים..." : "יאללה, נכנסים!"}
          </button>
        </form>
      </div>
    </main>
  );
}

function Game({ ident, onLost }: { ident: Identity; onLost: () => void }) {
  useWakeLock();
  const [picked, setPicked] = useState<{ q: number; choice: number } | null>(null);
  const [answerError, setAnswerError] = useState("");
  const [pickedValue, setPickedValue] = useState<number | null>(null);
  const now = useNow(250);

  const { state, online, refresh } = usePoll<PState>(
    async () => {
      const r = await api<PState>(`/api/state?pid=${encodeURIComponent(ident.pid)}&token=${encodeURIComponent(ident.token)}`);
      if (!r.ok) throw new PollError(r.status, r.retryAfter);
      return r.data;
    },
    // Slow enough for the host's request limits at ~80 phones, yet under the 4s intro so every
    // phone has the question before answers open.
    (s) => (s?.phase === "question" ? untilClose(s.deadline, 2000) : 3000),
  );

  const [showPrize, setShowPrize] = useState(false);
  const isPodium = state?.phase === "podium";
  useEffect(() => {
    if (!isPodium) return setShowPrize(false);
    // Matches the host, which reveals first place about 3s into the podium.
    const t = setTimeout(() => setShowPrize(true), 3000);
    return () => clearTimeout(t);
  }, [isPodium]);
  useResultHaptics(state?.phase, state?.q, state?.current?.type === "poll" ? null : state ? !!state.answer?.correct : null);

  const lost = state && !state.me;
  useEffect(() => {
    if (lost) onLost();
  }, [lost, onLost]);

  const answer = async (choice: number, value?: number) => {
    if (!state || picked?.q === state.q) return;
    navigator.vibrate?.(30);
    setPicked({ q: state.q, choice });
    setAnswerError("");
    // Retrying is safe: the server keeps only the first answer per player and question.
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const r = await apiRetry<{ error?: string }>(
          "/api/answer",
          {
            method: "POST",
            body: JSON.stringify({ pid: ident.pid, token: ident.token, q: state.q, choice, value }),
          },
          { tries: 6, baseMs: 400, maxMs: 4000 },
        );
        if (r.ok) break;
        if (r.status === 409 || r.status === 400 || r.status === 401) {
          setAnswerError(r.data?.error ?? "");
          break;
        }
      } catch {
        /* network kept failing; try another round */
      }
      await new Promise((res) => setTimeout(res, 400 * (attempt + 1)));
    }
    refresh();
  };

  if (!state || !state.me) {
    return (
      <main className="player-screen center">
        <div className="spinner" />
      </main>
    );
  }

  const me = state.me;
  const header = (
    <header className="player-header">
      <span className="chip">{me.name}</span>
      {state.phase !== "lobby" && state.total > 0 && (
        <span className="chip subtle">
          {Math.min(state.q + 1, state.total)}/{state.total}
        </span>
      )}
      <span className="chip score">{me.score.toLocaleString("he-IL")} נק׳</span>
    </header>
  );

  let body: React.ReactNode;
  const cur = state.current;
  const rotating = (lines: string[]) => lines[Math.floor(now / 4000) % lines.length];

  if (state.phase === "lobby") {
    body = (
      <div className="center-msg pop-in">
        <div className="big-emoji float">👶🏻</div>
        <h2>נכנסתם!</h2>
        <p className="joined-as">
          השם שלכם במשחק: <b>{me.name}</b>
        </p>
        {ident.renamedFrom && <p className="renamed-note">הכינוי &quot;{ident.renamedFrom}&quot; כבר היה תפוס, אז הוספנו לו מספר 🙂</p>}
        <p>רואים את השם שלכם על המסך?</p>
        <p className="muted">המשחק יתחיל עוד רגע...</p>
        <p className="fun-line" key={rotating(LOBBY_LINES)}>{rotating(LOBBY_LINES)}</p>
        <div className="dots"><span /><span /><span /></div>
      </div>
    );
  } else if (state.phase === "question" && cur) {
    const myAnswer = state.answer?.choice ?? (picked?.q === state.q ? picked.choice : null);
    const before = now < state.startsAt;
    const timeLeft = Math.max(0, Math.ceil((state.deadline - now) / 1000));
    if (before) {
      body = (
        <div className="center-msg pop-in" key={"intro" + state.q}>
          <p className="muted">שאלה {state.q + 1}</p>
          <h2 className="q-preview">{cur.text}</h2>
          <div className="get-ready">{Math.max(1, Math.ceil((state.startsAt - now) / 1000))}</div>
          <p className="muted">מתכוננים...</p>
        </div>
      );
    } else if (myAnswer != null) {
      const sliderGuess = state.answer?.value ?? (picked?.q === state.q ? pickedValue : null);
      body = (
        <div className="center-msg pop-in">
          {cur.type === "slider" && cur.slider ? (
            <div className="slider-picked">{sliderGuess != null ? formatSlider(sliderGuess, cur.slider) : "✓"}</div>
          ) : (
            <div className="picked-tile" style={{ background: colorFor(cur.type, myAnswer) }}>
              <Shape index={myAnswer} type={cur.type} size={56} />
            </div>
          )}
          <h2>{cur.type === "poll" ? "ההצבעה נקלטה!" : "התשובה נקלטה!"}</h2>
          <p className="muted">{answerError || "מחכים לשאר המשתתפים..."}</p>
          {!answerError && (
            <p className="fun-line" key={rotating(WAITING_LINES)}>
              {rotating(WAITING_LINES)}
            </p>
          )}
          <div className="dots"><span /><span /><span /></div>
        </div>
      );
    } else if (timeLeft <= 0) {
      body = (
        <div className="center-msg pop-in">
          <div className="big-emoji">⏰</div>
          <h2>נגמר הזמן!</h2>
        </div>
      );
    } else if (cur.type === "slider" && cur.slider) {
      body = (
        <div className="answer-wrap">
          <div className="phone-timer">
            <span>{timeLeft}</span>
          </div>
          <SliderAnswer
            key={state.q}
            spec={cur.slider}
            onSend={(v) => {
              setPickedValue(v);
              answer(-1, v);
            }}
          />
        </div>
      );
    } else {
      body = (
        <div className="answer-wrap">
          <div className="phone-timer">
            <span>{timeLeft}</span>
          </div>
          <div className={`answer-grid n${cur.answers.length}`}>
            {cur.answers.map((a, i) => (
              <button
                key={i}
                className="answer-btn"
                style={{ background: colorFor(cur.type, i) }}
                onClick={() => answer(i)}
              >
                <Shape index={i} type={cur.type} size={40} />
                <span className="answer-text">{a}</span>
              </button>
            ))}
          </div>
        </div>
      );
    }
  } else if ((state.phase === "reveal" || state.phase === "leaderboard") && cur) {
    const a = state.answer;
    const isPoll = cur.type === "poll";
    let cls = "result-none";
    let title = "לא הספקתם לענות";
    let emoji = "😅";
    let sub = "";
    let quip = "";
    const correctText =
      cur.correct.length === cur.answers.length
        ? "כל התשובות נכונות!"
        : (cur.correct.length > 1 ? "התשובות הנכונות: " : "התשובה הנכונה: ") +
          cur.correct.map((c) => cur.answers[c]).join(" / ");
    if (cur.type === "slider" && cur.slider) {
      const s = cur.slider;
      const target = s.answer != null ? formatSlider(s.answer, s) : "";
      if (a?.value != null) {
        const exact = s.answer != null && Math.abs(a.value - s.answer) < 1e-9;
        cls = a.correct ? "result-correct" : "result-wrong";
        title = exact ? "בול!" : a.correct ? "קרוב מאוד!" : "רחוק...";
        emoji = exact ? "🎯" : a.correct ? "🎉" : "🙈";
        sub = `ניחשתם ${formatSlider(a.value, s)} · התשובה: ${target} · +${a.points ?? 0}`;
      } else {
        sub = `התשובה: ${target}`;
      }
    } else if (isPoll) {
      cls = "result-poll";
      title = a ? "תודה שהצבעתם!" : "לא הצבעתם הפעם";
      emoji = a ? "🗳️" : "🤷";
      sub = "תוצאות ההצבעה על המסך";
    } else if (a?.correct) {
      cls = "result-correct";
      title = "נכון!";
      emoji = "🎉";
      sub = `+${a.points ?? 0} נקודות`;
    } else if (a) {
      cls = "result-wrong";
      title = "לא נכון";
      emoji = "💔";
      sub = correctText;
      quip = pick(WRONG_QUIPS, ident.pid + ":" + state.q);
    } else {
      sub = correctText;
    }
    body = (
      <div className={`result-card pop-in ${cls}`}>
        <div className="big-emoji">{emoji}</div>
        <h2>{title}</h2>
        {sub && <p className="result-sub">{sub}</p>}
        {!isPoll && a?.correct && me.streak > 1 && <p className="streak">🔥 {me.streak} ברצף!</p>}
        {!isPoll && a?.correct && me.streak >= 3 && (
          <p className="quip">{pick(me.streak === 3 ? STREAK_3 : STREAK_4_PLUS, ident.pid + ":" + state.q)}</p>
        )}
        {quip && <p className="quip">{quip}</p>}
        <div className="rank-pill">
          מקום <b>{me.rank}</b> מתוך {state.players}
        </div>
      </div>
    );
  } else if (state.phase === "podium") {
    const medal = me.rank === 1 ? "🥇" : me.rank === 2 ? "🥈" : me.rank === 3 ? "🥉" : "🍇";
    body = (
      <div className="result-card pop-in result-final">
        <div className="big-emoji float">{medal}</div>
        <h2>{me.rank <= 3 ? "על הפודיום!" : "כל הכבוד!"}</h2>
        <p className="personal-title">{personalTitle(me.rank, state.total, me.stats)}</p>
        <div className="rank-pill big">
          מקום <b>{me.rank}</b> מתוך {state.players}
        </div>
        <p className="result-sub">{me.score.toLocaleString("he-IL")} נקודות</p>
        {me.rank === 1 && showPrize && <p className="prize-banner pop-in">{PRIZE_TEXT}</p>}
        <p className="muted">תודה שהשתתפתם בשמחה שלנו 💗</p>
      </div>
    );
  }

  return (
    <main className={`player-screen phase-${state.phase}`}>
      {header}
      {!online && <div className="offline-bar">מתחברים מחדש...</div>}
      <section className="player-body">{body}</section>
      {(state.phase === "reveal" || state.phase === "leaderboard" || state.phase === "podium") && (
        <ReactionBar pid={ident.pid} token={ident.token} />
      )}
    </main>
  );
}

function SliderAnswer({ spec, onSend }: { spec: SliderView; onSend: (v: number) => void }) {
  const [value, setValue] = useState(() => snapToStep((spec.min + spec.max) / 2, spec));
  const lastBuzz = useRef(0);
  const steps = Math.round((spec.max - spec.min) / spec.step);
  const set = (v: number) => {
    const next = snapToStep(v, spec);
    if (next === value) return;
    setValue(next);
    const t = Date.now();
    if (t - lastBuzz.current > 60) {
      lastBuzz.current = t;
      navigator.vibrate?.(4);
    }
  };
  const nudge = (dir: number) => set(value + dir * spec.step);
  const pct = ((value - spec.min) / (spec.max - spec.min)) * 100;
  return (
    <div className="slider-answer">
      <div className="slider-value">{formatSlider(value, spec)}</div>
      <div className="slider-row" dir="ltr">
        <button className="slider-nudge" onClick={() => nudge(-1)} aria-label="פחות">
          −
        </button>
        <input
          type="range"
          className="big-range"
          min={0}
          max={steps}
          step={1}
          value={Math.round((value - spec.min) / spec.step)}
          onChange={(e) => set(spec.min + Number(e.target.value) * spec.step)}
          style={{ "--pct": `${pct}%` } as React.CSSProperties}
          aria-label="בחירת ערך"
        />
        <button className="slider-nudge" onClick={() => nudge(1)} aria-label="יותר">
          +
        </button>
      </div>
      <div className="slider-ends" dir="ltr">
        <span>{formatSlider(spec.min, spec)}</span>
        <span>{formatSlider(spec.max, spec)}</span>
      </div>
      <button className="btn btn-primary btn-big slider-send" onClick={() => onSend(value)}>
        שליחה ✓
      </button>
    </div>
  );
}
