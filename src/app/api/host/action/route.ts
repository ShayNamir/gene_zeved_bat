import {
  closeQuestion,
  getGame,
  getHostState,
  kickPlayer,
  resetGame,
  showLeaderboard,
  showPodium,
  startQuestion,
} from "@/lib/game";
import { json, readJson, route } from "@/lib/http";

export const dynamic = "force-dynamic";

export const POST = route(
  async (req) => {
    const b = await readJson(req, 2000);
    const action = String(b.action ?? "");
    const game = await getGame();
    switch (action) {
      case "next": {
        // Clients send the q_index they saw so a double click can't skip two steps.
        if (typeof b.q === "number" && b.q !== game.q_index) break;
        if (typeof b.phase === "string" && b.phase !== game.phase) break;
        if (game.phase === "lobby") await startQuestion(0, ["lobby"]);
        else if (game.phase === "question") await closeQuestion(game.q_index);
        else if (game.phase === "reveal") {
          if (game.q_index + 1 >= game.q_total) await showPodium(game.q_index);
          else await showLeaderboard(game.q_index);
        } else if (game.phase === "leaderboard") {
          const ok = await startQuestion(game.q_index + 1, ["leaderboard"]);
          if (!ok) await showPodium(game.q_index);
        }
        break;
      }
      case "podium":
        await showPodium(game.q_index);
        break;
      case "restart":
        await resetGame(true);
        break;
      case "reset":
        await resetGame(false);
        break;
      case "kick":
        await kickPlayer(String(b.id ?? ""));
        break;
      default:
        return json({ error: "פעולה לא מוכרת" }, 400);
    }
    return json(await getHostState());
  },
  { host: true },
);
