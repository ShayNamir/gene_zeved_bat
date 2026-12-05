// Simulates N phones + the host through a full game against a running server.
// Usage: BASE=http://localhost:3000 PIN=1234 PLAYERS=80 node scripts/loadtest.mjs
const BASE = process.env.BASE ?? "http://localhost:3000";
const PIN = process.env.PIN ?? "1234";
const N = Number(process.env.PLAYERS ?? 80);
const SKIP_Q = Number(process.env.SKIP_Q ?? 2); // on this question ~10% of players don't answer, so the timer closes it

const stats = new Map();
let errors = 0;
const errorSamples = [];

function record(name, ms, ok) {
  let s = stats.get(name);
  if (!s) stats.set(name, (s = { lat: [], fail: 0 }));
  s.lat.push(ms);
  if (!ok) s.fail++;
}

async function call(name, path, init = {}) {
  const t0 = performance.now();
  try {
    const res = await fetch(BASE + path, {
      ...init,
      headers: { "content-type": "application/json", ...(init.headers ?? {}) },
    });
    const data = await res.json().catch(() => null);
    const ms = performance.now() - t0;
    const ok = res.ok || res.status === 409;
    record(name, ms, ok);
    if (!ok) {
      errors++;
      if (errorSamples.length < 10) errorSamples.push(`${name} ${res.status} ${JSON.stringify(data)}`);
    }
    return { status: res.status, data };
  } catch (e) {
    record(name, performance.now() - t0, false);
    errors++;
    if (errorSamples.length < 10) errorSamples.push(`${name} ${e.message}`);
    return { status: 0, data: null };
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let done = false;
const answerLag = []; // time from answers opening (server) to the phone first seeing the question
const pctl = (arr, p) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};

async function player(i) {
  await sleep(Math.random() * 5000);
  let name = `שחקן ${i + 1}`;
  if (i % 20 === 0) name = "כפול"; // forces nickname dedupe
  let j = await call("join", "/api/join", { method: "POST", body: JSON.stringify({ name }) });
  if (!j.data?.ok && j.data?.suggestion) {
    j = await call("join", "/api/join", { method: "POST", body: JSON.stringify({ name: j.data.suggestion }) });
  }
  if (!j.data?.ok) throw new Error("join failed " + JSON.stringify(j.data));
  const { id, token } = j.data;
  const answered = new Set();
  const seen = new Set();
  let reconnected = false;
  let finalState = null;
  while (!done) {
    const r = await call("state", `/api/state?pid=${id}&token=${token}`);
    const s = r.data;
    if (s) {
      if (!s.me) throw new Error("player lost identity");
      if (s.phase === "question" && !seen.has(s.q)) {
        seen.add(s.q);
        answerLag.push(Math.max(0, s.now - s.startsAt + 0)); // >0 means it saw the question after answers opened
      }
      if (s.phase === "question" && !answered.has(s.q) && !s.answer) {
        answered.add(s.q);
        const skip = s.q === SKIP_Q && i % 10 === 0;
        if (!skip) {
          const openIn = Math.max(0, s.startsAt - s.now);
          const think = 400 + Math.random() * 7000;
          const q = s.q;
          const choices = s.current.answers.length;
          const sl = s.current.slider;
          const body = sl
            ? { pid: id, token, q, choice: -1, value: sl.min + Math.round((Math.random() * (sl.max - sl.min)) / sl.step) * sl.step }
            : { pid: id, token, q, choice: Math.floor(Math.random() * choices) };
          setTimeout(() => {
            call(sl ? "answer_slider" : "answer", "/api/answer", { method: "POST", body: JSON.stringify(body) });
          }, openIn + think);
        }
      }
      // A few phones "lock the screen" for 8s mid-game, then resume with the same identity.
      if (!reconnected && i % 16 === 5 && s.phase === "leaderboard" && s.q === 3) {
        reconnected = true;
        await sleep(8000);
        continue;
      }
      if ((s.phase === "reveal" || s.phase === "leaderboard" || s.phase === "lobby") && Math.random() < 0.15) {
        const emoji = ["👏", "😂", "❤️", "🔥", "😮"][Math.floor(Math.random() * 5)];
        call("react", "/api/react", { method: "POST", body: JSON.stringify({ pid: id, token, emoji }) });
      }
      if (s.phase === "podium") finalState = s;
      const wait = s.phase === "question" ? 1000 : s.phase === "lobby" ? 2000 : 1500;
      await sleep(wait + Math.random() * 200);
    } else {
      await sleep(1000);
    }
  }
  return finalState;
}

async function host() {
  const H = { headers: { "x-host-pin": PIN } };
  const log = [];
  let lastKey = "";
  while (true) {
    const { data: s } = await call("host_state", "/api/host/state", H);
    if (!s) {
      await sleep(700);
      continue;
    }
    const key = `${s.phase}:${s.q_index}`;
    if (key !== lastKey) {
      lastKey = key;
      log.push({ t: Date.now(), key, players: s.players, results: s.results });
      process.stdout.write(`[host] ${key} players=${s.players}${s.results ? ` answered=${s.results.answered}` : ""}\n`);
    }
    if (s.phase === "lobby" && s.players >= N) {
      await sleep(1000);
      await call("host_action", "/api/host/action", { ...H, method: "POST", body: JSON.stringify({ action: "next", q: s.q_index, phase: s.phase }) });
    } else if (s.phase === "reveal" || s.phase === "leaderboard") {
      await sleep(2000);
      await call("host_action", "/api/host/action", { ...H, method: "POST", body: JSON.stringify({ action: "next", q: s.q_index, phase: s.phase }) });
    } else if (s.phase === "podium") {
      await sleep(3500);
      return { log, final: s };
    }
    await sleep(700);
  }
}

const t0 = Date.now();
const hostP = host();
const playersP = Promise.allSettled(Array.from({ length: N }, (_, i) => player(i)));
const hostResult = await hostP;
done = true;
const settled = await playersP;
const failedPlayers = settled.filter((s) => s.status === "rejected");
const finals = settled.filter((s) => s.status === "fulfilled" && s.value).map((s) => s.value);

const summary = {
  base: BASE,
  players: N,
  durationSec: Math.round((Date.now() - t0) / 1000),
  totalRequests: [...stats.values()].reduce((a, s) => a + s.lat.length, 0),
  errors,
  errorSamples,
  failedPlayers: failedPlayers.map((f) => String(f.reason)),
  playersReachedPodium: finals.length,
  endpoints: Object.fromEntries(
    [...stats.entries()].map(([k, s]) => [
      k,
      { count: s.lat.length, fail: s.fail, p50: Math.round(pctl(s.lat, 50)), p95: Math.round(pctl(s.lat, 95)), p99: Math.round(pctl(s.lat, 99)), max: Math.round(Math.max(...s.lat)) },
    ]),
  ),
  questionSeenAfterOpenMs: { p50: pctl(answerLag, 50), p95: pctl(answerLag, 95), max: Math.max(0, ...answerLag) },
  perQuestionAnswered: hostResult.log
    .filter((l) => l.key.startsWith("reveal"))
    .map((l) => `${l.key} ${l.results?.answered}/${l.results?.players}${l.results?.closest ? ` closest=${l.results.closest.names.join("/")}@${l.results.closest.value} guesses=${l.results.guesses?.length}` : ""}`),
  podium: hostResult.final.results?.top?.map((p) => `${p.rank}. ${p.name} ${p.score}`),
};
console.log(JSON.stringify(summary, null, 2));
const { writeFile } = await import("node:fs/promises");
await writeFile(process.env.OUT ?? "loadtest-results.json", JSON.stringify(summary, null, 2));
