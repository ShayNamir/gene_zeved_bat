import { createHash, randomBytes, randomUUID } from "node:crypto";
import { sql, tx, type Query } from "./db";
import { SAMPLE_QUESTIONS } from "./sample-questions";
import {
  INTRO_MS,
  MAX_ANSWERS,
  MAX_NAME,
  MAX_PLAYERS,
  REACT_COOLDOWN_MS,
  REACTIONS,
  type LeaderRow,
  type Phase,
  type Question,
  type QuestionType,
  type Results,
  type SliderSpec,
  type Snapshot,
  snapToStep,
  sliderPoints,
} from "./types";

export interface GameRow {
  epoch: string;
  phase: Phase;
  q_index: number;
  q_total: number;
  current: Snapshot | null;
  starts_at: number;
  deadline: number;
  results: Results | null;
  version: number;
}

let initPromise: Promise<void> | undefined;

export function ensureInit(): Promise<void> {
  initPromise ??= (async () => {
    await sql(
      `insert into game (id, epoch) values (1, $1) on conflict (id) do nothing`,
      [randomBytes(6).toString("hex")],
    );
    const claimed = await sql(`update game set seeded = true where id = 1 and seeded = false returning id`);
    if (claimed.length > 0) {
      await replaceQuestions(defaultQuestions());
    } else {
      await upgradeOldDefaults();
    }
  })().catch((e) => {
    initPromise = undefined;
    throw e;
  });
  return initPromise;
}

function defaultQuestions(): Omit<Question, "id">[] {
  return SAMPLE_QUESTIONS.map((q) => ({ ...q, image: q.image ?? null, slider: q.slider ?? null }));
}

// sha256 of the first deployed default set (commit f84a215), as fingerprinted below.
const OLD_DEFAULTS_SHA = "53c145f2969664964533b3bc3b994dc1b7658d7c741e7fb0828fa9285d169269";

function fingerprint(rows: { type: string; text: string; answers: string[]; correct: number[]; time_limit: number }[]) {
  const canon = JSON.stringify(rows.map((q) => [q.type, q.text, q.answers, q.correct, q.time_limit]));
  return createHash("sha256").update(canon).digest("hex");
}

/**
 * Runs on each server instance's first request. If the stored set is still the untouched old default,
 * swaps in the current default set and resets the game (a test game may have been left mid-way).
 */
async function upgradeOldDefaults() {
  await tx(async (q) => {
    await q(`lock table questions in exclusive mode`);
    const rows = await q<QuestionRow>(`select * from questions order by position, id`);
    if (rows.length === 0 || rows.some((r) => r.image) || fingerprint(rows) !== OLD_DEFAULTS_SHA) return;
    await q(`delete from questions`);
    const list = defaultQuestions();
    for (let i = 0; i < list.length; i++) await insertQuestion(q, list[i], i);
    await q(`delete from answers`);
    await q(`delete from players`);
    await q(
      `update game set phase='lobby', q_index=-1, q_total=0, current=null, results=null, starts_at=0, deadline=0,
         epoch=$1, version=version+1 where id=1`,
      [randomBytes(6).toString("hex")],
    );
  });
}

export async function loadDefaultQuestions() {
  await replaceQuestions(defaultQuestions());
}

// ---------- questions ----------

interface QuestionRow {
  id: string;
  type: QuestionType;
  text: string;
  answers: string[];
  correct: number[];
  time_limit: number;
  image: string | null;
  image_v: number;
  slider: SliderSpec | null;
}

function rowToQuestion(r: QuestionRow): Question {
  return {
    id: r.id,
    type: r.type,
    text: r.text,
    answers: r.answers,
    correct: r.correct,
    timeLimit: r.time_limit,
    image: r.image,
    slider: r.slider ?? null,
  };
}

export async function listQuestions(): Promise<Question[]> {
  const rows = await sql<QuestionRow>(`select * from questions order by position, id`);
  return rows.map(rowToQuestion);
}

/** Like listQuestions, but uploaded photos come back as /api/image URLs to keep responses small. */
export async function listQuestionsForEditor(): Promise<Question[]> {
  const rows = await sql<QuestionRow>(`select * from questions order by position, id`);
  return rows.map((r) => ({ ...rowToQuestion(r), image: imageUrlFor(r) }));
}

const IMAGE_REF_RE = /^\/api\/image\/([0-9a-f-]{36})(\?v=\d+)?$/;

/** Turns /api/image/<id> references (unchanged photos) back into the stored image data. */
export async function resolveImageRefs(list: unknown[]) {
  const ids = list
    .map((q) => (q && typeof q === "object" ? (q as { image?: unknown }).image : null))
    .map((img) => (typeof img === "string" ? img.match(IMAGE_REF_RE)?.[1] : undefined))
    .filter((id): id is string => !!id);
  if (ids.length === 0) return list;
  const rows = await sql<{ id: string; image: string | null }>(`select id, image from questions where id = any($1)`, [ids]);
  const byId = new Map(rows.map((r) => [r.id, r.image]));
  return list.map((q) => {
    if (!q || typeof q !== "object") return q;
    const img = (q as { image?: unknown }).image;
    const id = typeof img === "string" ? img.match(IMAGE_REF_RE)?.[1] : undefined;
    return id ? { ...q, image: byId.get(id) ?? null } : q;
  });
}

export class ValidationError extends Error {}

const IMAGE_RE = /^(https:\/\/|\/samples\/)[^\s"'<>]{1,1000}$|^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;

export function validateQuestion(input: unknown, index = 0): Omit<Question, "id"> {
  const label = `שאלה ${index + 1}: `;
  if (!input || typeof input !== "object") throw new ValidationError(label + "מבנה לא תקין");
  const q = input as Record<string, unknown>;
  const type = (q.type ?? "mc") as string;
  if (!["mc", "tf", "poll", "slider"].includes(type)) throw new ValidationError(label + "סוג שאלה לא מוכר");
  const text = typeof q.text === "string" ? q.text.trim() : "";
  if (!text || text.length > 300) throw new ValidationError(label + "חסר טקסט שאלה (עד 300 תווים)");
  let timeLimit = Number(q.timeLimit ?? 20);
  if (!Number.isFinite(timeLimit)) timeLimit = 20;
  timeLimit = Math.round(Math.min(240, Math.max(5, timeLimit)));
  let image: string | null = null;
  if (typeof q.image === "string" && q.image.trim()) {
    const img = q.image.trim();
    if (img.length > 1_500_000 || !IMAGE_RE.test(img)) throw new ValidationError(label + "קישור תמונה לא תקין");
    image = img;
  }
  if (type === "slider") {
    const slider = validateSlider((q.slider ?? q) as Record<string, unknown>, label);
    return { type: "slider", text, answers: [], correct: [], timeLimit, image, slider };
  }
  let answers: string[];
  if (type === "tf") {
    answers = ["נכון", "לא נכון"];
  } else {
    if (!Array.isArray(q.answers)) throw new ValidationError(label + "חסרות תשובות");
    answers = q.answers.map((a) => (typeof a === "string" ? a.trim() : String(a ?? "").trim())).filter(Boolean);
    if (answers.length < 2 || answers.length > MAX_ANSWERS)
      throw new ValidationError(label + `צריך 2 עד ${MAX_ANSWERS} תשובות`);
    if (answers.some((a) => a.length > 80)) throw new ValidationError(label + "תשובה ארוכה מדי (עד 80 תווים)");
  }
  let correct: number[] = [];
  if (type !== "poll") {
    // Imports may give one or several correct answers, by index or by answer text.
    const raw = Array.isArray(q.correct) ? q.correct : [q.correct];
    const idx = raw.map((c) =>
      typeof c === "string" && !/^\d+$/.test(c.trim()) ? answers.indexOf(c.trim()) : Number(c),
    );
    if (idx.length === 0 || idx.some((c) => !Number.isInteger(c) || c < 0 || c >= answers.length))
      throw new ValidationError(label + "יש לסמן תשובה נכונה");
    correct = [...new Set(idx)].sort((a, b) => a - b);
    if (type === "tf" && correct.length !== 1) throw new ValidationError(label + "בנכון/לא נכון יש לבחור תשובה אחת");
  }
  return { type: type as QuestionType, text, answers, correct, timeLimit, image, slider: null };
}

function validateSlider(s: Record<string, unknown>, label: string): SliderSpec {
  const format = s.format === "weeks" ? "weeks" : "number";
  // Week-format values may be written as "41+2" (weeks+days).
  const num = (v: unknown) => {
    if (format === "weeks" && typeof v === "string" && /^\s*\d+\s*\+\s*\d+\s*$/.test(v)) {
      const [w, d] = v.split("+").map((x) => Number(x.trim()));
      return w * 7 + d;
    }
    return Number(v);
  };
  const min = num(s.min);
  const max = num(s.max);
  const step = format === "weeks" ? 1 : Number(s.step ?? 1);
  const answer = num(s.answer ?? s.correct);
  if (![min, max, step, answer].every(Number.isFinite) || step <= 0 || min >= max)
    throw new ValidationError(label + "טווח הסליידר לא תקין (מינימום, מקסימום, קפיצה)");
  if ((max - min) / step > 10000) throw new ValidationError(label + "יותר מדי ערכים בסליידר");
  if (answer < min || answer > max) throw new ValidationError(label + "התשובה הנכונה מחוץ לטווח");
  const unit = typeof s.unit === "string" ? s.unit.trim().slice(0, 12) : "";
  return { min, max, step, unit, format, answer: snapToStep(answer, { min, max, step }) };
}

async function insertQuestion(q: Query, data: Omit<Question, "id">, position: number) {
  const id = randomUUID();
  await q(
    `insert into questions (id, position, type, text, answers, correct, time_limit, image, slider)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      id,
      position,
      data.type,
      data.text,
      JSON.stringify(data.answers),
      JSON.stringify(data.correct),
      data.timeLimit,
      data.image,
      data.slider ? JSON.stringify(data.slider) : null,
    ],
  );
  return id;
}

export async function replaceQuestions(list: Omit<Question, "id">[]) {
  await tx(async (q) => {
    await q(`delete from questions`);
    for (let i = 0; i < list.length; i++) await insertQuestion(q, list[i], i);
  });
}

export async function addQuestion(data: Omit<Question, "id">) {
  const [{ max }] = await sql<{ max: number | null }>(`select max(position) as max from questions`);
  return insertQuestion(sql, data, (max ?? -1) + 1);
}

export async function updateQuestion(id: string, data: Omit<Question, "id">) {
  const rows = await sql(
    `update questions set type=$2, text=$3, answers=$4, correct=$5, time_limit=$6,
       image_v = case when image is distinct from $7 then image_v + 1 else image_v end, image=$7
     where id=$1 returning id`,
    [id, data.type, data.text, JSON.stringify(data.answers), JSON.stringify(data.correct), data.timeLimit, data.image],
  );
  return rows.length > 0;
}

export async function deleteQuestion(id: string) {
  await sql(`delete from questions where id=$1`, [id]);
}

export async function reorderQuestions(ids: string[]) {
  await tx(async (q) => {
    for (let i = 0; i < ids.length; i++) await q(`update questions set position=$2 where id=$1`, [ids[i], i]);
  });
}

export async function getImage(id: string) {
  const rows = await sql<{ image: string | null }>(`select image from questions where id=$1`, [id]);
  return rows[0]?.image ?? null;
}

function imageUrlFor(r: QuestionRow): string | null {
  if (!r.image) return null;
  if (r.image.startsWith("data:")) return `/api/image/${r.id}?v=${r.image_v}`;
  return r.image;
}

// ---------- game state ----------

export async function getGame(q: Query = sql): Promise<GameRow> {
  const rows = await q<GameRow>(
    `select epoch, phase, q_index, q_total, current, starts_at, deadline, results, version from game where id=1`,
  );
  return rows[0];
}

export function normalizeName(raw: string) {
  return raw
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_NAME);
}

export type JoinResult =
  | { ok: true; id: string; token: string; name: string; epoch: string }
  | { ok: false; error: string; suggestion?: string };

export async function joinPlayer(rawName: string): Promise<JoinResult> {
  const name = normalizeName(rawName);
  if (name.length < 1) return { ok: false, error: "נא להקליד כינוי" };
  const key = name.toLocaleLowerCase("he");
  const [{ n }] = await sql<{ n: number }>(`select count(*)::int as n from players`);
  if (n >= MAX_PLAYERS) return { ok: false, error: "המשחק מלא" };
  const id = randomUUID();
  const token = randomBytes(18).toString("base64url");
  const rows = await sql(
    `insert into players (id, name, name_key, token, joined_at) values ($1,$2,$3,$4,$5)
     on conflict (name_key) do nothing returning id`,
    [id, name, key, token, Date.now()],
  );
  if (rows.length === 0) {
    const taken = new Set(
      (await sql<{ name_key: string }>(`select name_key from players where name_key like $1`, [key.slice(0, MAX_NAME - 3) + "%"])).map(
        (r) => r.name_key,
      ),
    );
    let suggestion = name;
    for (let i = 2; i < 500; i++) {
      const cand = `${name.slice(0, MAX_NAME - String(i).length - 1)} ${i}`;
      if (!taken.has(cand.toLocaleLowerCase("he"))) {
        suggestion = cand;
        break;
      }
    }
    return { ok: false, error: "הכינוי הזה כבר תפוס", suggestion };
  }
  const game = await getGame();
  return { ok: true, id, token, name, epoch: game.epoch };
}

export async function startQuestion(index: number, fromPhases: Phase[]): Promise<boolean> {
  return tx(async (q) => {
    const game = await getGame(q);
    if (!fromPhases.includes(game.phase)) return false;
    if (game.phase !== "lobby" && index !== game.q_index + 1) return false;
    const qs = await q<QuestionRow>(`select * from questions order by position, id`);
    if (index >= qs.length) return false;
    const r = qs[index];
    const snap: Snapshot = {
      id: r.id,
      type: r.type,
      text: r.text,
      answers: r.answers,
      correct: r.correct,
      timeLimit: r.time_limit,
      imageUrl: imageUrlFor(r),
      slider: r.slider ?? null,
    };
    const startsAt = Date.now() + INTRO_MS;
    const updated = await q(
      `update game set phase='question', q_index=$1, q_total=$2, current=$3, starts_at=$4, deadline=$5,
         results=null, version=version+1
       where id=1 and phase=$6 and q_index=$7 returning version`,
      [index, qs.length, JSON.stringify(snap), startsAt, startsAt + r.time_limit * 1000, game.phase, game.q_index],
    );
    return updated.length > 0;
  });
}

interface PlayerScoreRow {
  id: string;
  name: string;
  score: number;
  last_points: number;
  prev_rank: number;
  streak: number;
}

const SCORE_COLS = "id, name, score, last_points, prev_rank, streak";

function rankRows(rows: PlayerScoreRow[]): LeaderRow[] {
  const sorted = [...rows].sort((a, b) => b.score - a.score);
  let rank = 0;
  let prevScore = Number.NaN;
  return sorted.map((r, i) => {
    if (r.score !== prevScore) rank = i + 1;
    prevScore = r.score;
    return { id: r.id, name: r.name, score: r.score, lastPoints: r.last_points, rank, prevRank: r.prev_rank, streak: r.streak };
  });
}

async function fastestCorrect(q: Query, qIndex: number) {
  const rows = await q<{ name: string; elapsed_ms: number }>(
    `select p.name, a.elapsed_ms from answers a join players p on p.id = a.player_id
     where a.q_index = $1 and a.correct order by a.elapsed_ms limit 1`,
    [qIndex],
  );
  return rows[0] ? { name: rows[0].name, ms: rows[0].elapsed_ms } : null;
}

function biggestClimb(ranked: LeaderRow[]) {
  let best: { name: string; from: number; to: number } | null = null;
  for (const r of ranked) {
    if (!r.prevRank) continue;
    const climb = r.prevRank - r.rank;
    if (climb >= 2 && (!best || climb > best.from - best.to)) best = { name: r.name, from: r.prevRank, to: r.rank };
  }
  return best;
}

export async function closeQuestion(qIndex: number): Promise<boolean> {
  return tx(async (q) => {
    const won = await q<{ current: Snapshot }>(
      `update game set phase='reveal', version=version+1 where id=1 and phase='question' and q_index=$1 returning current`,
      [qIndex],
    );
    if (won.length === 0) return false;
    const snap = won[0].current;
    const isPoll = snap.type === "poll";

    const before = await q<PlayerScoreRow>(`select ${SCORE_COLS} from players order by joined_at`);
    const beforeRanks = new Map(rankRows(before).map((r) => [r.id, r.rank]));

    await q(
      `update players p set
         score = p.score + coalesce(s.points, 0),
         last_points = coalesce(s.points, 0),
         streak = case when $2 then p.streak when s.correct then p.streak + 1 else 0 end
       from (select pl.id, a.points, a.correct from players pl
             left join answers a on a.player_id = pl.id and a.q_index = $1) s
       where s.id = p.id`,
      [qIndex, isPoll],
    );

    const after = await q<PlayerScoreRow>(`select ${SCORE_COLS} from players order by joined_at`);
    for (const r of after) r.prev_rank = beforeRanks.get(r.id) ?? 0;
    const ranked = rankRows(after);

    const dist = await q<{ choice: number; n: number }>(
      `select choice, count(*)::int as n from answers where q_index=$1 group by choice`,
      [qIndex],
    );
    const distribution = snap.answers.map(() => 0);
    let answered = 0;
    for (const d of dist) {
      if (d.choice >= 0 && d.choice < distribution.length) distribution[d.choice] = d.n;
      answered += d.n;
    }
    const results: Results = {
      distribution,
      answered,
      players: after.length,
      correctCount: snap.correct.reduce((sum, c) => sum + (distribution[c] ?? 0), 0),
      top: ranked.slice(0, 5),
      fastest: await fastestCorrect(q, qIndex),
      climber: biggestClimb(ranked),
    };
    if (snap.type === "slider" && snap.slider) {
      const target = snap.slider.answer;
      const guesses = await q<{ value: number; name: string; correct: boolean }>(
        `select a.value, p.name, a.correct from answers a join players p on p.id = a.player_id
         where a.q_index = $1 and a.value is not null`,
        [qIndex],
      );
      results.guesses = guesses.map((g) => g.value).slice(0, 400);
      results.correctCount = guesses.filter((g) => g.correct).length;
      if (guesses.length) {
        const best = Math.min(...guesses.map((g) => Math.abs(g.value - target)));
        const closest = guesses.filter((g) => Math.abs(Math.abs(g.value - target) - best) < 1e-9);
        results.closest = { names: closest.slice(0, 3).map((g) => g.name), value: closest[0].value };
      } else {
        results.closest = null;
      }
    }
    await q(`update game set results=$1 where id=1`, [JSON.stringify(results)]);
    return true;
  });
}

export async function showLeaderboard(qIndex: number) {
  await sql(`update game set phase='leaderboard', version=version+1 where id=1 and phase='reveal' and q_index=$1`, [qIndex]);
}

export async function showPodium(qIndex: number) {
  const rows = await sql<PlayerScoreRow>(`select ${SCORE_COLS} from players order by joined_at`);
  const ranked = rankRows(rows);
  const game = await getGame();
  const results: Results = {
    ...(game.results ?? { distribution: [], answered: 0, correctCount: 0 }),
    players: rows.length,
    top: ranked.slice(0, 5),
  };
  await sql(
    `update game set phase='podium', results=$2, version=version+1 where id=1 and phase in ('reveal','leaderboard') and q_index=$1`,
    [qIndex, JSON.stringify(results)],
  );
}

export async function resetGame(keepPlayers: boolean) {
  await tx(async (q) => {
    await q(`delete from answers`);
    if (keepPlayers) {
      await q(`update players set score=0, streak=0, last_points=0, prev_rank=0`);
      await q(
        `update game set phase='lobby', q_index=-1, current=null, results=null, starts_at=0, deadline=0, version=version+1 where id=1`,
      );
    } else {
      await q(`delete from players`);
      await q(
        `update game set phase='lobby', q_index=-1, current=null, results=null, starts_at=0, deadline=0,
           epoch=$1, version=version+1 where id=1`,
        [randomBytes(6).toString("hex")],
      );
    }
  });
}

export async function kickPlayer(id: string) {
  await tx(async (q) => {
    await q(`delete from answers where player_id=$1`, [id]);
    await q(`delete from players where id=$1`, [id]);
  });
}

/** Closes the running question once time is up or everyone has answered. */
export async function maybeClose(game: GameRow, players: number, answered: number) {
  if (game.phase !== "question") return false;
  const now = Date.now();
  if (now >= game.deadline + 300 || (players > 0 && answered >= players && now >= game.starts_at)) {
    return closeQuestion(game.q_index);
  }
  return false;
}

export type AnswerResult = { ok: true } | { ok: false; error: string; status: number };

export async function submitAnswer(
  playerId: string,
  token: string,
  qIndex: number,
  choice: number,
  value?: number,
): Promise<AnswerResult> {
  const game = await getGame();
  const now = Date.now();
  if (game.phase !== "question" || game.q_index !== qIndex || !game.current)
    return { ok: false, error: "השאלה כבר נסגרה", status: 409 };
  if (now < game.starts_at - 500) return { ok: false, error: "עוד רגע...", status: 409 };
  if (now > game.deadline + 1500) return { ok: false, error: "נגמר הזמן", status: 409 };
  const snap = game.current;
  const limitMs = snap.timeLimit * 1000;
  const elapsed = Math.min(limitMs, Math.max(0, now - game.starts_at));
  let correct: boolean | null;
  let points: number;
  let guess: number | null = null;
  if (snap.type === "slider" && snap.slider) {
    if (typeof value !== "number" || !Number.isFinite(value) || value < snap.slider.min || value > snap.slider.max)
      return { ok: false, error: "ערך לא תקין", status: 400 };
    guess = snapToStep(value, snap.slider);
    choice = -1;
    points = sliderPoints(guess, snap.slider);
    correct = points >= 500;
  } else {
    if (!Number.isInteger(choice) || choice < 0 || choice >= snap.answers.length)
      return { ok: false, error: "תשובה לא תקינה", status: 400 };
    correct = snap.type === "poll" ? null : snap.correct.includes(choice);
    points = correct ? Math.round(1000 * (1 - elapsed / limitMs / 2)) : 0;
  }
  const rows = await sql(
    `insert into answers (player_id, q_index, choice, elapsed_ms, correct, points, value)
     select $1, $2, $3, $4, $5, $6, $8 where exists (select 1 from players where id=$1 and token=$7)
     on conflict (player_id, q_index) do nothing returning player_id`,
    [playerId, qIndex, choice, elapsed, correct, points, token, guess],
  );
  if (rows.length === 0) {
    const exists = await sql(`select 1 from players where id=$1 and token=$2`, [playerId, token]);
    if (exists.length === 0) return { ok: false, error: "השחקן לא נמצא", status: 401 };
    return { ok: true };
  }
  const [c] = await sql<{ players: number; answered: number }>(
    `select (select count(*)::int from players) as players,
            (select count(*)::int from answers where q_index=$1) as answered`,
    [qIndex],
  );
  if (c.answered >= c.players) await closeQuestion(qIndex);
  return { ok: true };
}

export interface PlayerStateRow extends GameRow {
  players: number;
  answered: number;
  me_id: string | null;
  me_name: string | null;
  me_score: number | null;
  me_streak: number | null;
  me_last_points: number | null;
  me_rank: number | null;
  me_correct: number | null;
  me_answered: number | null;
  me_avg_ms: number | null;
  a_choice: number | null;
  a_correct: boolean | null;
  a_points: number | null;
  a_value: number | null;
}

export async function getPlayerState(playerId: string, token: string): Promise<PlayerStateRow> {
  const rows = await sql<PlayerStateRow>(
    `select g.epoch, g.phase, g.q_index, g.q_total, g.current, g.starts_at, g.deadline, g.results, g.version,
       (select count(*)::int from players) as players,
       (select count(*)::int from answers where q_index = g.q_index) as answered,
       me.id as me_id, me.name as me_name, me.score as me_score, me.streak as me_streak,
       me.last_points as me_last_points,
       case when me.id is null then null else (select count(*)::int + 1 from players o where o.score > me.score) end as me_rank,
       case when g.phase = 'podium' and me.id is not null then
         (select count(*)::int from answers x where x.player_id = me.id and x.correct) end as me_correct,
       case when g.phase = 'podium' and me.id is not null then
         (select count(*)::int from answers x where x.player_id = me.id) end as me_answered,
       case when g.phase = 'podium' and me.id is not null then
         (select avg(x.elapsed_ms)::int from answers x where x.player_id = me.id and x.correct) end as me_avg_ms,
       a.choice as a_choice, a.correct as a_correct, a.points as a_points, a.value as a_value
     from game g
     left join players me on me.id = $1 and me.token = $2
     left join answers a on a.player_id = me.id and a.q_index = g.q_index
     where g.id = 1`,
    [playerId, token],
  );
  return rows[0];
}

export type ReactResult = { ok: true } | { ok: false; status: number; error: string };

/** One reaction per player per cooldown; the cooldown claim and the token check are a single atomic update. */
export async function addReaction(playerId: string, token: string, emoji: string): Promise<ReactResult> {
  if (!REACTIONS.includes(emoji)) return { ok: false, status: 400, error: "תגובה לא מוכרת" };
  const game = await getGame();
  if (!["reveal", "leaderboard", "podium"].includes(game.phase)) return { ok: false, status: 409, error: "לא עכשיו" };
  const now = Date.now();
  const claimed = await sql(
    `update players set react_at = $3 where id = $1 and token = $2 and react_at <= $4 returning id`,
    [playerId, token, now, now - REACT_COOLDOWN_MS],
  );
  if (claimed.length === 0) return { ok: false, status: 429, error: "רגע..." };
  await sql(`insert into reactions (emoji, created_at) values ($1, $2)`, [emoji, now]);
  if (Math.random() < 0.05) await sql(`delete from reactions where created_at < $1`, [now - 60_000]);
  return { ok: true };
}

async function reactionsSince(since: number | null) {
  if (since == null) {
    const [r] = await sql<{ id: number | null }>(`select max(id) as id from reactions`);
    return { reactions: [] as { id: number; emoji: string }[], reactionId: Number(r?.id ?? 0) };
  }
  const rows = await sql<{ id: number; emoji: string }>(
    `select id, emoji from reactions where id > $1 and created_at > $2 order by id limit 60`,
    [since, Date.now() - 10_000],
  );
  const ids = rows.map((r) => Number(r.id));
  return { reactions: rows.map((r) => ({ id: Number(r.id), emoji: r.emoji })), reactionId: ids.length ? Math.max(...ids) : since };
}

export async function getHostState(since: number | null = null) {
  const game = await getGame();
  const [c] = await sql<{ players: number; answered: number }>(
    `select (select count(*)::int from players) as players,
            (select count(*)::int from answers where q_index=$1) as answered`,
    [game.q_index],
  );
  const closed = await maybeClose(game, c.players, c.answered);
  const g = closed ? await getGame() : game;
  const names =
    g.phase === "lobby"
      ? await sql<{ id: string; name: string }>(`select id, name from players order by joined_at desc limit 300`)
      : [];
  const [{ n: questionCount }] = await sql<{ n: number }>(`select count(*)::int as n from questions`);
  const react = await reactionsSince(since);
  return { ...g, players: c.players, answered: c.answered, names, questionCount, ...react, now: Date.now() };
}
