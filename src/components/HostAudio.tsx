"use client";

import { useEffect, useRef, useState } from "react";
import {
  isAudioUnlocked,
  playMusic,
  setMusicEnabled,
  setMusicTempo,
  setSfxEnabled,
  sfx,
  unlockAudio,
} from "@/lib/sound";
import type { Phase } from "@/lib/types";

const MUSIC_KEY = "zeved-quiz-music";
const SFX_KEY = "zeved-quiz-sfx";

function readPref(key: string) {
  try {
    return localStorage.getItem(key) !== "off";
  } catch {
    return true;
  }
}

/** Music and sound-effect toggles, persisted per browser. Audio unlocks on the first host click. */
export function useAudioPrefs() {
  const [music, setMusic] = useState(true);
  const [effects, setEffects] = useState(true);
  const [unlocked, setUnlocked] = useState(false);

  useEffect(() => {
    const m = readPref(MUSIC_KEY);
    const e = readPref(SFX_KEY);
    setMusic(m);
    setEffects(e);
    setMusicEnabled(m);
    setSfxEnabled(e);
    const unlock = () => {
      unlockAudio();
      setTimeout(() => setUnlocked(isAudioUnlocked()), 50);
    };
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  const toggleMusic = () => {
    const v = !music;
    setMusic(v);
    setMusicEnabled(v);
    localStorage.setItem(MUSIC_KEY, v ? "on" : "off");
  };
  const toggleEffects = () => {
    const v = !effects;
    setEffects(v);
    setSfxEnabled(v);
    localStorage.setItem(SFX_KEY, v ? "on" : "off");
  };
  return { music, effects, unlocked, toggleMusic, toggleEffects };
}

export function AudioButtons({ prefs }: { prefs: ReturnType<typeof useAudioPrefs> }) {
  return (
    <>
      <button
        className={`icon-btn ${prefs.music ? "" : "off"}`}
        onClick={prefs.toggleMusic}
        title={prefs.music ? "כיבוי מוזיקה" : "הפעלת מוזיקה"}
        aria-pressed={prefs.music}
      >
        🎵
      </button>
      <button
        className={`icon-btn ${prefs.effects ? "" : "off"}`}
        onClick={prefs.toggleEffects}
        title={prefs.effects ? "כיבוי אפקטים" : "הפעלת אפקטים"}
        aria-pressed={prefs.effects}
      >
        {prefs.effects ? "🔊" : "🔇"}
      </button>
    </>
  );
}

export function AudioHint({ prefs }: { prefs: ReturnType<typeof useAudioPrefs> }) {
  if (prefs.unlocked || (!prefs.music && !prefs.effects)) return null;
  return <span className="audio-hint">לחצו בכל מקום להפעלת הסאונד</span>;
}

interface AudioState {
  phase: Phase;
  q_index: number;
  players: number;
  starts_at: number;
  deadline: number;
}

/** Drives background music and effects from the host's game state. */
export function useHostAudio(state: AudioState | null, now: number) {
  const prev = useRef<{ phase?: Phase; q?: number; players?: number; tick?: number; gong?: number }>({});

  useEffect(() => {
    if (!state) return;
    const p = prev.current;
    const changed = p.phase !== state.phase || p.q !== state.q_index;
    if (changed) {
      switch (state.phase) {
        case "lobby":
        case "leaderboard":
          playMusic("lobby");
          break;
        case "question":
          playMusic("tension");
          if (p.phase !== undefined) sfx.start();
          break;
        case "reveal":
          playMusic(null);
          if (p.phase === "question") sfx.drumroll(1.0);
          break;
        case "podium":
          playMusic("victory");
          if (p.phase !== undefined) {
            sfx.drumroll(2.6);
            const ids = [setTimeout(() => sfx.applause(5), 2800), setTimeout(() => sfx.fireworks(4), 3000)];
            prev.current = { ...p, phase: state.phase, q: state.q_index, players: state.players };
            return () => ids.forEach(clearTimeout);
          }
          break;
      }
    }
    if (state.phase === "lobby" && p.players !== undefined && state.players > p.players) sfx.pop();
    prev.current = { ...p, phase: state.phase, q: state.q_index, players: state.players };
  }, [state?.phase, state?.q_index, state?.players]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!state || state.phase !== "question") return;
    if (now < state.starts_at) {
      setMusicTempo(0.9);
      return;
    }
    const leftMs = state.deadline - now;
    setMusicTempo(1 + Math.max(0, Math.min(1, (6000 - leftMs) / 6000)) * 0.6);
    const left = Math.ceil(leftMs / 1000);
    if (left <= 5 && left > 0 && prev.current.tick !== state.q_index * 1000 + left) {
      prev.current.tick = state.q_index * 1000 + left;
      sfx.tick(left <= 3);
    }
    if (leftMs <= 0 && prev.current.gong !== state.q_index) {
      prev.current.gong = state.q_index;
      playMusic(null);
      sfx.gong();
    }
  }, [now, state]);
}
