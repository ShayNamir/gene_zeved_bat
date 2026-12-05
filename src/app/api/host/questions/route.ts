import {
  getGame,
  listQuestionsForEditor,
  replaceQuestions,
  resolveImageRefs,
  validateQuestion,
  ValidationError,
} from "@/lib/game";
import { json, readJson, route } from "@/lib/http";

export const dynamic = "force-dynamic";

export const GET = route(async () => json({ questions: await listQuestionsForEditor() }), { host: true });

export const PUT = route(
  async (req) => {
    const b = await readJson(req, 4_000_000);
    const list = Array.isArray(b) ? b : b.questions;
    if (!Array.isArray(list)) throw new ValidationError("חסרה רשימת שאלות");
    if (list.length > 100) throw new ValidationError("עד 100 שאלות");
    const game = await getGame();
    if (game.phase === "question") throw new ValidationError("אי אפשר לשמור בזמן שאלה פעילה");
    const valid = (await resolveImageRefs(list)).map((q, i) => validateQuestion(q, i));
    await replaceQuestions(valid);
    return json({ questions: await listQuestionsForEditor() });
  },
  { host: true },
);
