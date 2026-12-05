// Browser check of streak lines, quips, badges, reactions and the final title.
// Usage: BASE=http://localhost:3000 PIN=1234 OUT=./shots CHROME=/usr/local/bin/google-chrome node scripts/humor-shots.mjs
import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";

const BASE = process.env.BASE ?? "http://localhost:3000";
const PIN = process.env.PIN ?? "1234";
const OUT = process.env.OUT ?? "./shots";
await mkdir(OUT, { recursive: true });
const H = { "content-type": "application/json", "x-host-pin": PIN };
const post = (p, body) => fetch(BASE + p, { method: "POST", headers: H, body: JSON.stringify(body) }).then((r) => r.json());
const hs = () => fetch(BASE + "/api/host/state", { headers: H }).then((r) => r.json());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await post("/api/host/action", { action: "reset" });
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
const hostCtx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
await hostCtx.addInitScript((pin) => localStorage.setItem("zeved-quiz-host-pin", pin), PIN);
const host = await hostCtx.newPage();
await host.goto(BASE + "/host");
await host.waitForSelector(".lobby");
const phoneOpts = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const phone = await (await browser.newContext(phoneOpts)).newPage();
await phone.goto(BASE + "/");
await phone.fill(".name-input", "דודה מיכל");
await phone.click("button.btn-primary");
await phone.waitForSelector(".fun-line");
await phone.screenshot({ path: `${OUT}/humor-phone-lobby-line.png` });
const wrongPhone = await (await browser.newContext(phoneOpts)).newPage();
await wrongPhone.goto(BASE + "/");
await wrongPhone.fill(".name-input", "סבא יוסי");
await wrongPhone.click("button.btn-primary");
const bots = [];
for (const n of ["נועה", "איתי", "רוני", "תמר", "עמית", "שירה"]) bots.push(await post("/api/join", { name: n }));
await sleep(1000);
await post("/api/host/action", { action: "next" });

for (let q = 0; q < 5; q++) {
  let s = await hs();
  await sleep(Math.max(0, s.starts_at - s.now) + 300);
  const c = s.current.correct[0];
  const n = s.current.answers.length;
  await phone.waitForSelector(".answer-btn");
  await phone.locator(".answer-btn").nth(c).tap();
  await wrongPhone.locator(".answer-btn").nth((c + 1) % n).tap().catch(() => {});
  if (q === 0) {
    await sleep(300);
    await wrongPhone.screenshot({ path: `${OUT}/humor-phone-waiting-line.png` });
  }
  for (const [i, b] of bots.entries()) {
    await post("/api/answer", { pid: b.id, token: b.token, q, choice: q >= 3 && i === 5 ? c : (c + 1 + (i % 2)) % n });
  }
  await host.waitForSelector(".reveal");
  await phone.waitForSelector(".result-card");
  await sleep(600);
  if (q === 0) await wrongPhone.screenshot({ path: `${OUT}/humor-phone-wrong-quip.png` });
  if (q === 2) await phone.screenshot({ path: `${OUT}/humor-phone-streak-3.png` });
  if (q === 3) {
    await phone.screenshot({ path: `${OUT}/humor-phone-streak-4.png` });
    await host.screenshot({ path: `${OUT}/humor-host-reveal-fastest.png` });
  }
  s = await hs();
  await post("/api/host/action", { action: "next", q, phase: "reveal" });
  await host.waitForSelector(".leaderboard");
  if (q === 4) {
    for (let k = 0; k < 6; k++) {
      await phone.locator(".reaction-btn").nth(k % 5).tap();
      await wrongPhone.locator(".reaction-btn").nth((k + 2) % 5).tap();
      await post("/api/react", { pid: bots[k].id, token: bots[k].token, emoji: ["👏", "😂", "❤️", "🔥", "😮"][k % 5] });
      await sleep(750);
    }
    await sleep(300);
    await host.screenshot({ path: `${OUT}/humor-host-leaderboard-reactions.png` });
    await phone.screenshot({ path: `${OUT}/humor-phone-reactions.png` });
    await post("/api/host/action", { action: "podium" });
  } else {
    await sleep(500);
    await post("/api/host/action", { action: "next", q, phase: "leaderboard" });
  }
}
await phone.waitForSelector(".personal-title", { timeout: 6000 });
await wrongPhone.waitForSelector(".personal-title", { timeout: 6000 });
await sleep(600);
await phone.screenshot({ path: `${OUT}/humor-phone-final-title.png` });
await wrongPhone.screenshot({ path: `${OUT}/humor-phone-final-title-2.png` });
await browser.close();
console.log("done");
