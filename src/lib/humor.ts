/** Stable pseudo-random pick, so a line doesn't change on every re-render/poll. */
export function pick<T>(list: T[], seed: string): T {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return list[Math.abs(h) % list.length];
}

export const STREAK_3 = ["יש לך מידע פנים, הא? 🤔", "מישהו פה עשה שיעורי בית 📚", "מכירים את גפן מקרוב, רואים 🍇"];
export const STREAK_4_PLUS = [
  "זה כבר חשוד... 🕵️",
  "מישהו פה מקבל עדכונים מהעריסה? 👶",
  "עוד אחת ונבקש לראות תעודה מזהה 🪪",
  "את זה אי אפשר לנחש. מודיעין משפחתי! 🕶️",
];

export const WRONG_QUIPS = [
  "לא נורא, גם המיילדת התבלבלה 😅",
  "גפן מאוכזבת 🍼",
  "גם ההורים לא היו בטוחים 🤷",
  "זה בסדר, גם גפן עוד לומדת 🍇",
  "פספוס קטן, חיבוק גדול 🤗",
  "נו, לפחות ניסיתם! 💪",
  "תשובה יצירתית! לא נכונה, אבל יצירתית 🎨",
];

export const LOBBY_LINES = [
  "גפן ישנה, דברו בשקט 🤫",
  "מחממים את הבקבוק... 🍼",
  "סופרים בני דודים... 👨‍👩‍👧",
  "מחליפים חיתול, עוד רגע מתחילים 🧷",
  "גפן בודקת מי הגיע 👀",
];

export const WAITING_LINES = [
  "מחכים לשאר המשפחה... 🐢",
  "גפן ישנה, דברו בשקט 🤫",
  "סבתא עוד מחפשת את המשקפיים 👓",
  "מישהו פה חושב ממש לאט 🤔",
  "בינתיים, אפשר לנשנש משהו 🍰",
];

export interface FinalStats {
  correct: number;
  answered: number;
  avgMs: number | null;
}

/** A kind, gender-neutral title for the end of the game, based on how the player did. */
export function personalTitle(rank: number, total: number, stats: FinalStats | null): string {
  const s = stats ?? { correct: 0, answered: 0, avgMs: null };
  const ratio = total > 0 ? s.correct / total : 0;
  if (rank === 1) return "אלופ/ת המשפחה 👑";
  if (rank <= 3) return "הדוד/ה הכי מעודכן/ת 📰";
  if (s.avgMs != null && s.avgMs < 4000 && s.correct >= 2) return "הזריז/ה של המשפחה ⚡";
  if (ratio >= 0.7) return "מכיר/ה את גפן מקרוב 🍇";
  if (total > 0 && s.answered < total / 2) return "בא/ה בשביל הכיבוד 🍰";
  if (ratio < 0.3) return "ניחושים זה גם כישרון 🎲";
  return "חבר/ת כבוד במועדון של גפן 💗";
}
