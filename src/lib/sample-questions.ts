import type { Question } from "./types";

type Seed = Omit<Question, "id" | "image"> & { image?: string | null };

export const SAMPLE_QUESTIONS: Seed[] = [
  {
    type: "mc",
    text: "באיזה תאריך עברי גפן נולדה?",
    answers: ["ט\"ו חשוון", "כ' חשוון", "ג' כסלו", "כ\"ה חשוון"],
    correct: [1],
    timeLimit: 20,
  },
  {
    type: "mc",
    text: "באיזה משקל גפן נולדה?",
    answers: ["3.080 ק\"ג", "3.450 ק\"ג", "2.950 ק\"ג", "3.280 ק\"ג"],
    correct: [3],
    timeLimit: 20,
  },
  {
    type: "mc",
    text: "באיזה שבוע הריון גפן נולדה?",
    answers: ["39+4", "41+2", "40+0", "38+5"],
    correct: [1],
    timeLimit: 20,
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
    type: "mc",
    text: "באיזה בית חולים גפן נולדה?",
    answers: ["אסף הרופא", "איכילוב", "שיבא תל השומר", "וולפסון"],
    correct: [0],
    timeLimit: 20,
  },
  {
    type: "mc",
    text: "כמה פעמים ההורים המאושרים עשו ביקורת הריון עודפת במיון?",
    answers: ["2", "5", "3", "7"],
    correct: [1],
    timeLimit: 20,
  },
  {
    type: "mc",
    text: "כמה בני דודים יש לגפן?",
    answers: ["4", "7", "5", "3"],
    correct: [2],
    timeLimit: 20,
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
