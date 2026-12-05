export type QuestionType = "mc" | "tf" | "poll";

export interface Question {
  id: string;
  type: QuestionType;
  text: string;
  answers: string[];
  /** Indices of every correct answer; empty for polls. */
  correct: number[];
  timeLimit: number;
  image: string | null;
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
}

export interface LeaderRow {
  id: string;
  name: string;
  score: number;
  lastPoints: number;
  rank: number;
  prevRank: number;
}

export interface Results {
  distribution: number[];
  answered: number;
  players: number;
  correctCount: number;
  top: LeaderRow[];
}

export const INTRO_MS = 4000;
export const MAX_PLAYERS = 300;
export const MAX_NAME = 16;
export const MAX_ANSWERS = 4;
export const TIME_LIMITS = [5, 10, 15, 20, 30, 45, 60, 90, 120];
