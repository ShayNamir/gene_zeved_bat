import { getGame, listQuestionsForEditor, loadDefaultQuestions, ValidationError } from "@/lib/game";
import { json, route } from "@/lib/http";

export const dynamic = "force-dynamic";

export const POST = route(
  async () => {
    const game = await getGame();
    if (game.phase === "question") throw new ValidationError("אי אפשר להחליף שאלות בזמן שאלה פעילה");
    await loadDefaultQuestions();
    return json({ questions: await listQuestionsForEditor() });
  },
  { host: true },
);
