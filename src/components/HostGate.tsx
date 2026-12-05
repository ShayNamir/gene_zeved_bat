"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client";

const PIN_KEY = "zeved-quiz-host-pin";

/** Renders children with the host PIN once it has been verified (or set up on first run). */
export function HostGate({ children }: { children: (pin: string, logout: () => void) => React.ReactNode }) {
  const [pin, setPin] = useState<string | null>(null);
  const [pinSet, setPinSet] = useState<boolean | null>(null);
  const [input, setInput] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const saved = localStorage.getItem(PIN_KEY);
      if (saved) {
        const r = await api("/api/host/auth", { method: "POST", body: JSON.stringify({ pin: saved }) });
        if (r.ok) {
          setPin(saved);
          return;
        }
        localStorage.removeItem(PIN_KEY);
      }
      const s = await api<{ pinSet: boolean }>("/api/host/auth");
      setPinSet(s.data?.pinSet ?? true);
    })().catch(() => setError("אין חיבור לשרת"));
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await api<{ error?: string }>("/api/host/auth", {
        method: "POST",
        body: JSON.stringify({ pin: input, setup: !pinSet }),
      });
      if (r.ok) {
        localStorage.setItem(PIN_KEY, input.trim());
        setPin(input.trim());
      } else setError(r.data?.error ?? "שגיאה");
    } catch {
      setError("אין חיבור לשרת");
    } finally {
      setBusy(false);
    }
  };

  const logout = () => {
    localStorage.removeItem(PIN_KEY);
    setPin(null);
    setPinSet(true);
    setInput("");
  };

  if (pin) return <>{children(pin, logout)}</>;
  if (pinSet === null)
    return (
      <main className="host-screen center">
        {error ? <p className="form-error">{error}</p> : <div className="spinner" />}
      </main>
    );
  return (
    <main className="host-screen center">
      <form className="join-card pop-in" onSubmit={submit}>
        <div className="logo-badge">🔐</div>
        <h1>{pinSet ? "כניסת מנחה" : "הגדרת קוד מנחה"}</h1>
        <p className="muted">
          {pinSet ? "הקלידו את קוד המנחה" : "בחרו קוד (4 תווים לפחות). רק מי שיודע אותו יוכל לנהל את המשחק."}
        </p>
        <input
          className="name-input"
          type="password"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="קוד מנחה"
          autoFocus
          aria-label="קוד מנחה"
        />
        {error && <div className="form-error">{error}</div>}
        <button className="btn btn-primary btn-big" disabled={busy || input.trim().length < (pinSet ? 1 : 4)}>
          {pinSet ? "כניסה" : "שמירה וכניסה"}
        </button>
      </form>
    </main>
  );
}
