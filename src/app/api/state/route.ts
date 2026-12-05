import { getPlayerState, maybeClose } from "@/lib/game";
import { json, route } from "@/lib/http";

export const dynamic = "force-dynamic";

export const GET = route(async (req) => {
  const url = new URL(req.url);
  const pid = url.searchParams.get("pid") ?? "";
  const token = url.searchParams.get("token") ?? "";
  let s = await getPlayerState(pid, token);
  if (await maybeClose(s, s.players, s.answered)) s = await getPlayerState(pid, token);

  const showCorrect = s.phase !== "question";
  const current = s.current
    ? {
        type: s.current.type,
        text: s.current.text,
        answers: s.current.answers,
        timeLimit: s.current.timeLimit,
        correct: showCorrect ? s.current.correct : [],
      }
    : null;

  return json({
    now: Date.now(),
    epoch: s.epoch,
    phase: s.phase,
    q: s.q_index,
    total: s.q_total,
    startsAt: s.starts_at,
    deadline: s.deadline,
    current,
    players: s.players,
    me: s.me_id
      ? {
          name: s.me_name,
          score: s.me_score,
          streak: s.me_streak,
          lastPoints: s.me_last_points,
          rank: s.me_rank,
        }
      : null,
    answer:
      s.a_choice == null
        ? null
        : {
            choice: s.a_choice,
            correct: showCorrect ? s.a_correct : null,
            points: showCorrect ? s.a_points : null,
          },
  });
});
