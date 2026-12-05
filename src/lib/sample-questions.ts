import type { Question } from "./types";

type Seed = Omit<Question, "id" | "image" | "slider"> & {
  image?: string | null;
  slider?: Question["slider"];
};

export const SAMPLE_QUESTIONS: Seed[] = [
  {
    type: "mc",
    text: "באיזה תאריך עברי גפן נולדה?",
    answers: ["ט\"ו חשוון", "כ' חשוון", "ג' כסלו", "כ\"ה חשוון"],
    correct: [1],
    timeLimit: 20,
  },
  {
    type: "slider",
    text: "באיזה משקל גפן נולדה?",
    answers: [],
    correct: [],
    timeLimit: 25,
    slider: { min: 2.5, max: 4.5, step: 0.01, unit: "ק\"ג", format: "number", answer: 3.28 },
  },
  {
    type: "slider",
    text: "באיזה שבוע הריון גפן נולדה?",
    answers: [],
    correct: [],
    timeLimit: 25,
    slider: { min: 37 * 7, max: 43 * 7, step: 1, unit: "", format: "weeks", answer: 41 * 7 + 2 },
  },
  {
    type: "mc",
    text: "איך גפן נרדמת?",
    answers: ["מנשא עם סקוואטים", "על הידיים", "בעגלה", "לבד בעריסה, בלי עזרה 😇"],
    correct: [0, 1, 2],
    timeLimit: 20,
  },
  {
    type: "mc",
    text: "איפה גפן ישנה הכי טוב?",
    answers: ["עריסה", "עגלה", "בספה", "מנשא"],
    correct: [2],
    timeLimit: 20,
  },
  {
    type: "tf",
    text: "גפן נולדה באיכילוב",
    answers: ["נכון", "לא נכון"],
    correct: [1],
    timeLimit: 15,
  },
  {
    type: "slider",
    text: "כמה פעמים ההורים המאושרים עשו ביקורת הריון עודפת במיון?",
    answers: [],
    correct: [],
    timeLimit: 20,
    slider: { min: 0, max: 10, step: 1, unit: "", format: "number", answer: 5 },
  },
  {
    type: "tf",
    text: "לגפן יש 5 בני דודים",
    answers: ["נכון", "לא נכון"],
    correct: [0],
    timeLimit: 15,
  },
  {
    type: "mc",
    text: "כמה מיילדות התחלפו בשביל ליילד את גפן המתוקה?",
    answers: ["3", "1", "2", "4"],
    correct: [0],
    timeLimit: 20,
  },
  {
    type: "mc",
    text: "למי גפן דומה?",
    answers: ["יהונתן, אח של שלו", "ניר", "אימרי, אחיין של ניר", "המיילדת"],
    correct: [0, 1, 2, 3],
    timeLimit: 20,
  },
];
