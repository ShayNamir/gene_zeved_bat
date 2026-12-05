// Drives a full game in real browsers and saves screenshots (and a host video).
// Usage: BASE=http://localhost:3000 PIN=1234 OUT=./shots CHROME=/usr/local/bin/google-chrome node scripts/screenshots.mjs
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";

const BASE = process.env.BASE ?? "http://localhost:3000";
const PIN = process.env.PIN ?? "1234";
const OUT = process.env.OUT ?? "./shots";
const VIDEO = process.env.VIDEO_DIR;
await mkdir(OUT, { recursive: true });

const post = (p, body, pin) =>
  fetch(BASE + p, {
    method: "POST",
    headers: { "content-type": "application/json", ...(pin ? { "x-host-pin": pin } : {}) },
    body: JSON.stringify(body),
  }).then((r) => r.json());
const hostState = () => fetch(BASE + "/api/host/state", { headers: { "x-host-pin": PIN } }).then((r) => r.json());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await post("/api/host/auth", { pin: PIN, setup: true });
await post("/api/host/action", { action: "reset" }, PIN);

const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
const cursorScript = () => {
  window.addEventListener("DOMContentLoaded", () => {
    const c = document.createElement("div");
    c.style.cssText =
      "position:fixed;width:22px;height:22px;border-radius:50%;background:rgba(255,255,255,.85);border:3px solid #2b0f4c;z-index:99999;pointer-events:none;transform:translate(-50%,-50%);left:-40px;top:-40px;transition:left .08s,top .08s";
    document.body.appendChild(c);
    window.addEventListener("mousemove", (e) => {
      c.style.left = e.clientX + "px";
      c.style.top = e.clientY + "px";
    });
  });
};
const hostCtx = await browser.newContext({
  viewport: { width: 1600, height: 900 },
  ...(VIDEO ? { recordVideo: { dir: VIDEO, size: { width: 1600, height: 900 } } } : {}),
});
await hostCtx.addInitScript((pin) => localStorage.setItem("zeved-quiz-host-pin", pin), PIN);
await hostCtx.addInitScript(cursorScript);
const host = await hostCtx.newPage();
await host.goto(BASE + "/host");
await host.waitForSelector(".lobby");

const phoneOpts = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const phoneCtx = await browser.newContext(phoneOpts);
const phone = await phoneCtx.newPage();
await phone.goto(BASE + "/");
await phone.fill(".name-input", "סבתא רחל");
await sleep(700);
await phone.screenshot({ path: `${OUT}/phone-1-join.png` });
await phone.click("button.btn-primary");
await phone.waitForSelector(".center-msg h2");

const phone2Ctx = await browser.newContext(phoneOpts);
const phone2 = await phone2Ctx.newPage();
await phone2.goto(BASE + "/");
await phone2.fill(".name-input", "דוד משה");
await phone2.click("button.btn-primary");

const names = ["אבא שלו", "אמא ניר", "יהונתן", "אימרי", "סבא יוסי", "דודה מיכל", "נועה", "איתי", "רוני", "תמר", "עמית", "שירה", "בן", "הילה", "אורי", "מאיה", "גיל", "ליה", "דנה", "עידו", "יעל", "אלון"];
const bots = [];
for (const n of names) {
  const r = await post("/api/join", { name: n });
  if (r.ok) bots.push(r);
}
await sleep(1500);
await phone.screenshot({ path: `${OUT}/phone-2-waiting.png` });
await host.screenshot({ path: `${OUT}/host-1-lobby.png` });

await host.hover("button.btn-xl");
await host.click("button.btn-xl");
await host.waitForSelector(".q-intro");
await sleep(1200);
await host.screenshot({ path: `${OUT}/host-2-question-intro.png` });
await phone.screenshot({ path: `${OUT}/phone-3-get-ready.png` });

await host.waitForSelector(".q-live", { timeout: 8000 });
await phone.waitForSelector(".answer-btn");
let s = await hostState();
for (const [i, b] of bots.entries()) {
  if (i % 4 === 3) continue;
  await post("/api/answer", { pid: b.id, token: b.token, q: s.q_index, choice: i % 3 === 0 ? 2 : i % 4 });
}
await sleep(1500);
await phone.screenshot({ path: `${OUT}/phone-4-answer.png` });
await host.screenshot({ path: `${OUT}/host-3-question.png` });
await phone.locator(".answer-btn").nth(1).tap();
await sleep(500);
await phone.screenshot({ path: `${OUT}/phone-5-answered.png` });
await phone2.locator(".answer-btn").nth(0).tap();

await host.hover(".answered-box .btn");
await host.click(".answered-box .btn");
await host.waitForSelector(".reveal");
await sleep(1500);
await host.screenshot({ path: `${OUT}/host-4-reveal.png` });
await phone.waitForSelector(".result-card", { timeout: 5000 });
await phone.screenshot({ path: `${OUT}/phone-6-result.png` });
await phone2.waitForSelector(".result-card", { timeout: 5000 });
await phone2.screenshot({ path: `${OUT}/phone-6b-result-wrong.png` });

await host.click(".reveal-footer .btn");
await host.waitForSelector(".leaderboard");
await sleep(1500);
await host.screenshot({ path: `${OUT}/host-5-leaderboard.png` });

// Play through the rest quickly, then the podium.
for (let guard = 0; guard < 80; guard++) {
  s = await hostState();
  if (s.phase === "podium") break;
  if (s.phase === "question") {
    if (s.now < s.starts_at) await sleep(s.starts_at - s.now + 100);
    if (s.q_index === 3) {
      await host.waitForSelector(".q-live");
      await sleep(400);
      await host.screenshot({ path: `${OUT}/host-3b-question-4-answers.png` });
    }
    for (const [i, b] of bots.entries()) {
      await post("/api/answer", { pid: b.id, token: b.token, q: s.q_index, choice: (i + s.q_index) % s.current.answers.length });
    }
    const ph = phone.locator(".answer-btn");
    if (await ph.count()) await ph.nth(s.current.correct?.[0] ?? 0).tap().catch(() => {});
    const ph2 = phone2.locator(".answer-btn");
    if (await ph2.count()) await ph2.nth(0).tap().catch(() => {});
    await sleep(800);
  }
  await post("/api/host/action", { action: "next", q: s.q_index, phase: (await hostState()).phase }, PIN);
  await sleep(600);
}
await host.waitForSelector(".podium-screen");
await sleep(3800);
await host.screenshot({ path: `${OUT}/host-6-podium.png` });
await phone.waitForSelector(".result-final", { timeout: 5000 });
await phone.screenshot({ path: `${OUT}/phone-7-final.png` });

// Reconnect check: reload the phone; it must come back as the same player.
await phone.reload();
await phone.waitForSelector(".result-final", { timeout: 8000 });
console.log("reload kept identity:", await phone.locator(".player-header .chip").first().innerText());

await host.goto(BASE + "/host/editor");
await host.waitForSelector(".q-card");
await host.screenshot({ path: `${OUT}/host-7-editor.png` });

await hostCtx.close();
await browser.close();
console.log("done");
