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
        slider: s.current.slider
          ? { ...s.current.slider, answer: showCorrect ? s.current.slider.answer : null }
          : null,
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
          stats:
            s.me_answered == null
              ? null
              : { correct: s.me_correct ?? 0, answered: s.me_answered, avgMs: s.me_avg_ms },
        }
      : null,
    answer:
      s.a_choice == null
        ? null
        : {
            choice: s.a_choice,
            correct: showCorrect ? s.a_correct : null,
            points: showCorrect ? s.a_points : null,
            value: s.a_value,
          },
  });
});
