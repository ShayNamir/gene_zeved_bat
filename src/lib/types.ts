export type QuestionType = "mc" | "tf" | "poll" | "slider";

export interface SliderSpec {
  min: number;
  max: number;
  step: number;
  unit: string;
  /** "weeks" shows a day count as weeks+days, e.g. 289 -> 41+2. */
  format: "number" | "weeks";
  answer: number;
}

export interface Question {
  id: string;
  type: QuestionType;
  text: string;
  answers: string[];
  /** Indices of every correct answer; empty for polls and sliders. */
  correct: number[];
  timeLimit: number;
  image: string | null;
  slider: SliderSpec | null;
}

export type Phase = "lobby" | "question" | "reveal" | "leaderboard" | "podium";

export interface Snapshot {
  id: string;
  type: QuestionType;
  text: string;
  answers: string[];
  correct: number[];
  timeLimit: number;
  imageUrl: string | null;
  slider: SliderSpec | null;
}

export interface LeaderRow {
  id: string;
  name: string;
  score: number;
  lastPoints: number;
  rank: number;
  prevRank: number;
  streak: number;
}

export const REACTIONS = ["👏", "😂", "❤️", "🔥", "😮"];
export const REACT_COOLDOWN_MS = 700;

export interface Results {
  distribution: number[];
  answered: number;
  players: number;
  correctCount: number;
  top: LeaderRow[];
  /** Slider questions: every guess, and who came closest. */
  guesses?: number[];
  closest?: { names: string[]; value: number } | null;
  fastest?: { name: string; ms: number } | null;
  climber?: { name: string; from: number; to: number } | null;
}

export const PRIZE_TEXT = "🎉 הזוכה המאושר/ת זכה/תה בחופשה זוגית לתאילנד, מתנת יניב זגורי! 🌴🎉";

export const INTRO_MS = 4000;
export const MAX_PLAYERS = 300;
export const MAX_NAME = 16;
export const MAX_ANSWERS = 4;
export const TIME_LIMITS = [5, 10, 15, 20, 30, 45, 60, 90, 120];

function stepDecimals(step: number) {
  const s = String(step);
  return s.includes(".") ? s.split(".")[1].length : 0;
}

export function snapToStep(v: number, s: Pick<SliderSpec, "min" | "max" | "step">) {
  const n = Math.round((v - s.min) / s.step);
  const snapped = s.min + n * s.step;
  return Number(Math.min(s.max, Math.max(s.min, snapped)).toFixed(stepDecimals(s.step)));
}

export function formatSlider(v: number, s: Pick<SliderSpec, "step" | "unit" | "format">) {
  if (s.format === "weeks") {
    const d = Math.round(v);
    return `${Math.floor(d / 7)}+${d % 7}`;
  }
  const num = v.toFixed(stepDecimals(s.step));
  return s.unit ? `${num} ${s.unit}` : num;
}

/** Closeness score: exact = 1000, falling linearly to 0 at a quarter of the range away. */
export function sliderPoints(guess: number, s: SliderSpec) {
  const zeroAt = (s.max - s.min) / 4;
  const d = Math.abs(guess - s.answer);
  return Math.round(1000 * Math.max(0, 1 - d / zeroAt));
}
