"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { HostGate } from "@/components/HostGate";
import { colorFor, Shape } from "@/components/shapes";
import { api } from "@/lib/client";
import { formatSlider, MAX_ANSWERS, TIME_LIMITS, type Question, type QuestionType, type SliderSpec } from "@/lib/types";

type Draft = Omit<Question, "id"> & { key: string };

let keySeq = 0;
const newKey = () => `k${++keySeq}`;

function blank(): Draft {
  return { key: newKey(), type: "mc", text: "", answers: ["", "", "", ""], correct: [0], timeLimit: 20, image: null, slider: null };
}

const DEFAULT_SLIDER: SliderSpec = { min: 0, max: 10, step: 1, unit: "", format: "number", answer: 5 };

function toDraft(q: Partial<Question>): Draft {
  return {
    key: newKey(),
    type: q.type ?? "mc",
    text: q.text ?? "",
    answers: q.answers ?? ["", ""],
    correct: Array.isArray(q.correct) ? q.correct : q.correct == null ? [] : [Number(q.correct)],
    timeLimit: q.timeLimit ?? 20,
    image: q.image ?? null,
    slider: q.slider ?? null,
  };
}

const EXAMPLE = `{
  "questions": [
    {
      "type": "mc",
      "text": "באיזה חודש גפן נולדה?",
      "answers": ["חשוון", "כסלו", "טבת", "אלול"],
      "correct": "חשוון",
      "timeLimit": 20
    },
    {
      "type": "mc",
      "text": "שאלה עם כמה תשובות נכונות",
      "answers": ["א", "ב", "ג"],
      "correct": [0, 2]
    },
    { "type": "tf", "text": "גפן אוהבת אמבטיה", "correct": 0 },
    { "type": "poll", "text": "למי היא דומה?", "answers": ["לאבא", "לאמא"] }
  ]
}`;

export default function EditorPage() {
  return <HostGate>{(pin) => <Editor pin={pin} />}</HostGate>;
}

function Editor({ pin }: { pin: string }) {
  const [list, setList] = useState<Draft[] | null>(null);
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [importText, setImportText] = useState("");

  useEffect(() => {
    api<{ questions: Question[] }>("/api/host/questions", { pin }).then((r) => {
      if (r.ok) setList(r.data.questions.map(toDraft));
      else setMsg({ text: "טעינה נכשלה", err: true });
    });
  }, [pin]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const update = (next: Draft[]) => {
    setList(next);
    setDirty(true);
    setMsg(null);
  };
  const patch = (i: number, p: Partial<Draft>) => update(list!.map((q, j) => (j === i ? { ...q, ...p } : q)));
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= list!.length) return;
    const next = [...list!];
    [next[i], next[j]] = [next[j], next[i]];
    update(next);
  };

  const save = async () => {
    if (!list) return;
    setSaving(true);
    const payload = list.map(({ key: _k, ...q }) => ({ ...q, answers: q.answers.filter((a) => a.trim() !== "") }));
    const r = await api<{ questions?: Question[]; error?: string }>("/api/host/questions", {
      method: "PUT",
      pin,
      body: JSON.stringify({ questions: payload }),
    });
    setSaving(false);
    if (r.ok && r.data.questions) {
      setList(r.data.questions.map(toDraft));
      setDirty(false);
      setMsg({ text: `נשמר ✓ (${r.data.questions.length} שאלות)` });
    } else {
      setMsg({ text: r.data?.error ?? "השמירה נכשלה", err: true });
    }
  };

  const doImport = (mode: "replace" | "append") => {
    try {
      const parsed = JSON.parse(importText);
      const arr = Array.isArray(parsed) ? parsed : parsed.questions;
      if (!Array.isArray(arr)) throw new Error();
      const drafts = arr.map((q: Partial<Question>) => {
        const d = toDraft(q);
        if (d.type === "tf") d.answers = ["נכון", "לא נכון"];
        if (typeof (q as { correct?: unknown }).correct === "string" || Array.isArray(q.correct)) {
          const raw = Array.isArray(q.correct) ? q.correct : [q.correct];
          d.correct = (raw as unknown[]).map((c) => (typeof c === "string" && !/^\d+$/.test(c) ? d.answers.indexOf(c) : Number(c)));
        }
        return d;
      });
      update(mode === "replace" ? drafts : [...(list ?? []), ...drafts]);
      setShowImport(false);
      setImportText("");
      setMsg({ text: `יובאו ${drafts.length} שאלות — לחצו "שמירה" כדי לשמור` });
    } catch {
      setMsg({ text: "JSON לא תקין", err: true });
    }
  };

  const loadDefaults = async () => {
    if (!confirm("להחליף את כל השאלות הנוכחיות בשאלות ברירת המחדל של גפן? שינויים שלא נשמרו ושאלות שהוספתם יימחקו.")) return;
    setSaving(true);
    const r = await api<{ questions?: Question[]; error?: string }>("/api/host/questions/defaults", { method: "POST", pin });
    setSaving(false);
    if (r.ok && r.data.questions) {
      setList(r.data.questions.map(toDraft));
      setDirty(false);
      setMsg({ text: `נטענו שאלות ברירת המחדל ✓ (${r.data.questions.length} שאלות)` });
    } else {
      setMsg({ text: r.data?.error ?? "הטעינה נכשלה", err: true });
    }
  };

  const exportJson = () => {
    const data = { questions: (list ?? []).map(({ key: _k, ...q }) => q) };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "gefen-quiz-questions.json";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const loadFile = (f: File | undefined) => {
    if (!f) return;
    f.text().then((t) => {
      setImportText(t);
      setShowImport(true);
    });
  };

  if (!list) {
    return (
      <main className="host-screen center">
        {msg ? <p className="form-error">{msg.text}</p> : <div className="spinner" />}
      </main>
    );
  }

  return (
    <main className="editor">
      <div className="editor-top">
        <h1>עריכת שאלות</h1>
        <div className="editor-actions">
          <Link href="/host" className="btn btn-light" onClick={(e) => dirty && !confirm("יש שינויים שלא נשמרו. לצאת?") && e.preventDefault()}>
            ↩ חזרה למשחק
          </Link>
          <button className="btn btn-light" onClick={() => setShowImport(!showImport)}>
            ⬆ ייבוא JSON
          </button>
          <button className="btn btn-light" onClick={exportJson}>
            ⬇ ייצוא JSON
          </button>
          <button className="btn btn-light" onClick={loadDefaults} disabled={saving}>
            ↺ טען את שאלות ברירת המחדל
          </button>
        </div>
      </div>

      {showImport && (
        <div className="import-box pop-in">
          <p>
            הדביקו JSON או{" "}
            <label style={{ textDecoration: "underline", cursor: "pointer" }}>
              בחרו קובץ
              <input type="file" accept=".json,application/json" hidden onChange={(e) => loadFile(e.target.files?.[0])} />
            </label>
            . <b>correct</b> יכול להיות מספר התשובה (מ־0), הטקסט שלה, או רשימה של כמה תשובות נכונות.
          </p>
          <textarea value={importText} onChange={(e) => setImportText(e.target.value)} placeholder={EXAMPLE} />
          <div className="editor-actions" style={{ marginTop: 8 }}>
            <button className="btn btn-primary" onClick={() => doImport("append")} disabled={!importText.trim()}>
              הוספה לסוף הרשימה
            </button>
            <button
              className="btn btn-danger"
              onClick={() => confirm("להחליף את כל השאלות הקיימות?") && doImport("replace")}
              disabled={!importText.trim()}
            >
              החלפת כל השאלות
            </button>
          </div>
          <details>
            <summary>דוגמה</summary>
            <pre>{EXAMPLE}</pre>
          </details>
        </div>
      )}

      {list.map((q, i) => (
        <QuestionCard
          key={q.key}
          q={q}
          index={i}
          count={list.length}
          onChange={(p) => patch(i, p)}
          onMove={(d) => move(i, d)}
          onDelete={() => confirm("למחוק את השאלה?") && update(list.filter((_, j) => j !== i))}
          onDuplicate={() => update([...list.slice(0, i + 1), { ...q, key: newKey() }, ...list.slice(i + 1)])}
        />
      ))}

      <button className="btn btn-light btn-big" onClick={() => update([...list, blank()])}>
        ＋ הוספת שאלה
      </button>

      <div className="save-bar">
        {msg && <span className={`save-msg ${msg.err ? "err" : ""}`}>{msg.text}</span>}
        {dirty && !msg && <span className="save-msg">יש שינויים שלא נשמרו</span>}
        <button className="btn btn-light" onClick={save} disabled={saving || !dirty}>
          {saving ? "שומר..." : "💾 שמירה"}
        </button>
      </div>
    </main>
  );
}

function QuestionCard({
  q,
  index,
  count,
  onChange,
  onMove,
  onDelete,
  onDuplicate,
}: {
  q: Draft;
  index: number;
  count: number;
  onChange: (p: Partial<Draft>) => void;
  onMove: (d: number) => void;
  onDelete: () => void;
  onDuplicate: () => void;
}) {
  const setType = (type: QuestionType) => {
    if (type === "slider") return onChange({ type, answers: [], correct: [], slider: q.slider ?? DEFAULT_SLIDER });
    if (q.type === "slider") return onChange({ type, answers: type === "tf" ? ["נכון", "לא נכון"] : ["", "", "", ""], correct: type === "poll" ? [] : [0], slider: null });
    if (type === "tf") onChange({ type, answers: ["נכון", "לא נכון"], correct: [0] });
    else if (q.type === "tf") onChange({ type, answers: ["", "", "", ""], correct: type === "poll" ? [] : [0] });
    else onChange({ type, correct: type === "poll" ? [] : q.correct.length ? q.correct : [0] });
  };
  const toggleCorrect = (i: number) => {
    if (q.type === "tf") return onChange({ correct: [i] });
    const has = q.correct.includes(i);
    const next = has ? q.correct.filter((c) => c !== i) : [...q.correct, i].sort();
    if (next.length) onChange({ correct: next });
  };
  const setAnswer = (i: number, v: string) => onChange({ answers: q.answers.map((a, j) => (j === i ? v : a)) });
  const removeAnswer = (i: number) =>
    onChange({
      answers: q.answers.filter((_, j) => j !== i),
      correct: q.correct.filter((c) => c !== i).map((c) => (c > i ? c - 1 : c)),
    });

  const onImage = async (file: File | undefined) => {
    if (!file) return;
    try {
      onChange({ image: await resizeImage(file) });
    } catch {
      alert("לא הצלחנו לקרוא את התמונה. נסו קובץ JPG או PNG.");
    }
  };

  return (
    <div className="q-card">
      <div className="q-card-head">
        <span className="q-num">{index + 1}</span>
        <select value={q.type} onChange={(e) => setType(e.target.value as QuestionType)} aria-label="סוג שאלה">
          <option value="mc">בחירה מרובה</option>
          <option value="tf">נכון / לא נכון</option>
          <option value="poll">הצבעה (בלי תשובה נכונה)</option>
          <option value="slider">סליידר (ניחוש מספר)</option>
        </select>
        <select value={q.timeLimit} onChange={(e) => onChange({ timeLimit: Number(e.target.value) })} aria-label="זמן">
          {TIME_LIMITS.map((t) => (
            <option key={t} value={t}>
              {t} שניות
            </option>
          ))}
        </select>
        <div className="q-card-tools">
          <button className="tool-btn" onClick={() => onMove(-1)} disabled={index === 0} title="למעלה">
            ▲
          </button>
          <button className="tool-btn" onClick={() => onMove(1)} disabled={index === count - 1} title="למטה">
            ▼
          </button>
          <button className="tool-btn" onClick={onDuplicate} title="שכפול">
            ⧉
          </button>
          <button className="tool-btn" onClick={onDelete} title="מחיקה">
            🗑
          </button>
        </div>
      </div>
      <textarea value={q.text} onChange={(e) => onChange({ text: e.target.value })} placeholder="טקסט השאלה" maxLength={300} />
      {q.type === "slider" && q.slider && <SliderFields s={q.slider} onChange={(slider) => onChange({ slider })} />}
      <div className="ans-row" hidden={q.type === "slider"}>
        {q.answers.map((a, i) => (
          <div key={i} className="ans-input" style={{ background: colorFor(q.type, i) }}>
            <Shape index={i} type={q.type} size={22} />
            <input
              type="text"
              value={a}
              onChange={(e) => setAnswer(i, e.target.value)}
              placeholder={`תשובה ${i + 1}`}
              disabled={q.type === "tf"}
              maxLength={80}
            />
            {q.type !== "poll" && (
              <label>
                <input
                  type={q.type === "tf" ? "radio" : "checkbox"}
                  checked={q.correct.includes(i)}
                  onChange={() => toggleCorrect(i)}
                  name={`c-${q.key}`}
                />
                נכונה
              </label>
            )}
            {q.type !== "tf" && q.answers.length > 2 && (
              <button className="tool-btn" style={{ width: 28, height: 28 }} onClick={() => removeAnswer(i)} title="הסרת תשובה">
                ✕
              </button>
            )}
          </div>
        ))}
      </div>
      <div className="q-extra">
        {q.type !== "tf" && q.type !== "slider" && q.answers.length < MAX_ANSWERS && (
          <button className="btn btn-ghost" style={{ color: "#2b0f4c", background: "#f3ecff" }} onClick={() => onChange({ answers: [...q.answers, ""] })}>
            ＋ תשובה
          </button>
        )}
        <label className="btn btn-ghost" style={{ color: "#2b0f4c", background: "#f3ecff" }}>
          🖼 תמונה
          <input type="file" accept="image/*" hidden onChange={(e) => onImage(e.target.files?.[0])} />
        </label>
        {q.image && (
          <>
            <img className="q-thumb" src={q.image} alt="" />
            <button className="tool-btn" onClick={() => onChange({ image: null })} title="הסרת תמונה">
              ✕
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** Phone photos can be several MB; shrink to a projector-friendly JPEG that stays well under the upload limit. */
async function resizeImage(file: File): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("decode"));
    el.src = URL.createObjectURL(file);
  });
  const encode = (max: number, quality: number) => {
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", quality);
  };
  let url = encode(1280, 0.8);
  if (url.length > 900_000) url = encode(1024, 0.7);
  if (url.length > 900_000) url = encode(800, 0.6);
  URL.revokeObjectURL(img.src);
  return url;
}

function SliderFields({ s, onChange }: { s: SliderSpec; onChange: (s: SliderSpec) => void }) {
  const weeks = s.format === "weeks";
  // Week-format sliders are edited as "weeks+days" text and stored as a day count.
  const show = (v: number) => (weeks ? formatSlider(v, s) : String(v));
  const parse = (t: string) => {
    const m = t.match(/^\s*(\d+)\s*\+\s*(\d+)\s*$/);
    return weeks && m ? Number(m[1]) * 7 + Number(m[2]) : Number(t);
  };
  const field = (label: string, key: "min" | "max" | "answer" | "step") => (
    <label className="slider-field">
      {label}
      <input
        type="text"
        inputMode="decimal"
        defaultValue={key === "step" ? String(s.step) : show(s[key])}
        disabled={key === "step" && weeks}
        onBlur={(e) => {
          const v = key === "step" ? Number(e.target.value) : parse(e.target.value);
          if (Number.isFinite(v)) onChange({ ...s, [key]: v });
        }}
      />
    </label>
  );
  return (
    <div className="slider-fields" key={s.format}>
      <label className="slider-field">
        תצוגה
        <select
          value={s.format}
          onChange={(e) =>
            onChange(
              e.target.value === "weeks"
                ? { ...s, format: "weeks", step: 1, unit: "", min: 37 * 7, max: 43 * 7, answer: 40 * 7 }
                : { ...s, format: "number" },
            )
          }
        >
          <option value="number">מספר</option>
          <option value="weeks">שבועות+ימים</option>
        </select>
      </label>
      {field("מינימום", "min")}
      {field("מקסימום", "max")}
      {field("קפיצה", "step")}
      {field("תשובה נכונה", "answer")}
      {!weeks && (
        <label className="slider-field">
          יחידה
          <input type="text" defaultValue={s.unit} maxLength={12} onBlur={(e) => onChange({ ...s, unit: e.target.value })} />
        </label>
      )}
      <span className="slider-preview">
        {formatSlider(s.min, s)} … {formatSlider(s.max, s)} · נכונה: {formatSlider(s.answer, s)}
      </span>
    </div>
  );
}
