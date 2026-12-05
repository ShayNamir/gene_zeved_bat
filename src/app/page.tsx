"use client";

import { useCallback, useEffect, useState } from "react";
import { api, useNow, usePoll, useWakeLock } from "@/lib/client";
import { colorFor, Shape } from "@/components/shapes";

interface Identity {
  pid: string;
  token: string;
  name: string;
  epoch: string;
}

interface PState {
  now: number;
  epoch: string;
  phase: "lobby" | "question" | "reveal" | "leaderboard" | "podium";
  q: number;
  total: number;
  startsAt: number;
  deadline: number;
  current: { type: string; text: string; answers: string[]; timeLimit: number; correct: number[] } | null;
  players: number;
  me: { name: string; score: number; streak: number; lastPoints: number; rank: number } | null;
  answer: { choice: number; correct: boolean | null; points: number | null } | null;
}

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
      const r = await api<{ ok: boolean; id: string; token: string; name: string; epoch: string; error?: string; suggestion?: string }>(
        "/api/join",
        { method: "POST", body: JSON.stringify({ name }) },
      );
      if (r.data?.ok) {
        onJoined({ pid: r.data.id, token: r.data.token, name: r.data.name, epoch: r.data.epoch });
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
  const now = useNow(250);

  const { state, online, refresh } = usePoll<PState>(
    async () => {
      const r = await api<PState>(`/api/state?pid=${encodeURIComponent(ident.pid)}&token=${encodeURIComponent(ident.token)}`);
      if (!r.ok) throw new Error("bad");
      return r.data;
    },
    (s) => (s?.phase === "question" ? 1000 : s?.phase === "lobby" ? 2000 : 1500),
  );

  const lost = state && !state.me;
  useEffect(() => {
    if (lost) onLost();
  }, [lost, onLost]);

  const answer = async (choice: number) => {
    if (!state || picked?.q === state.q) return;
    navigator.vibrate?.(30);
    setPicked({ q: state.q, choice });
    setAnswerError("");
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const r = await api<{ error?: string }>("/api/answer", {
          method: "POST",
          body: JSON.stringify({ pid: ident.pid, token: ident.token, q: state.q, choice }),
        });
        if (r.ok) break;
        if (r.status === 409 || r.status === 400 || r.status === 401) {
          setAnswerError(r.data?.error ?? "");
          break;
        }
      } catch {
        await new Promise((res) => setTimeout(res, 400 * (attempt + 1)));
      }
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

  if (state.phase === "lobby") {
    body = (
      <div className="center-msg pop-in">
        <div className="big-emoji float">👶🏻</div>
        <h2>נכנסתם!</h2>
        <p>רואים את השם שלכם על המסך?</p>
        <p className="muted">המשחק יתחיל עוד רגע...</p>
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
      body = (
        <div className="center-msg pop-in">
          <div className="picked-tile" style={{ background: colorFor(cur.type, myAnswer) }}>
            <Shape index={myAnswer} type={cur.type} size={56} />
          </div>
          <h2>{cur.type === "poll" ? "ההצבעה נקלטה!" : "התשובה נקלטה!"}</h2>
          <p className="muted">{answerError || "מחכים לשאר המשתתפים..."}</p>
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
    const correctText =
      cur.correct.length === cur.answers.length
        ? "כל התשובות נכונות!"
        : (cur.correct.length > 1 ? "התשובות הנכונות: " : "התשובה הנכונה: ") +
          cur.correct.map((c) => cur.answers[c]).join(" / ");
    if (isPoll) {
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
    } else {
      sub = correctText;
    }
    body = (
      <div className={`result-card pop-in ${cls}`}>
        <div className="big-emoji">{emoji}</div>
        <h2>{title}</h2>
        {sub && <p className="result-sub">{sub}</p>}
        {!isPoll && a?.correct && me.streak > 1 && <p className="streak">🔥 {me.streak} ברצף!</p>}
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
        <div className="rank-pill big">
          מקום <b>{me.rank}</b> מתוך {state.players}
        </div>
        <p className="result-sub">{me.score.toLocaleString("he-IL")} נקודות</p>
        <p className="muted">תודה שהשתתפתם בשמחה שלנו 💗</p>
      </div>
    );
  }

  return (
    <main className={`player-screen phase-${state.phase}`}>
      {header}
      {!online && <div className="offline-bar">מתחברים מחדש...</div>}
      <section className="player-body">{body}</section>
    </main>
  );
}
