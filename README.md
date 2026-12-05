# זבד הבת של גפן · החידון

Kahoot-style live quiz for Gefen's zeved bat. Hebrew, RTL, mobile-first.

- `/` — players (phones): scan the QR, pick a nickname, answer.
- `/host` — host screen for the projector (protected by a host PIN).
- `/host/editor` — add/edit/reorder questions, multiple correct answers, images, JSON import/export.

## Run locally

```bash
npm install
npm run build
npm start            # http://localhost:3000  (host: http://localhost:3000/host)
```

Without `DATABASE_URL` the app uses in-memory PGlite (state resets on restart).
With `DATABASE_URL` set it uses Postgres; `npm run build` applies `migrations/*.sql`.

## Host PIN

The host PIN comes only from the `HOST_PIN` environment variable (a secret on the published app;
`HOST_PIN=<pin> npm start` locally). Without it, `/host` stays locked.
5 wrong attempts in total (from anyone) lock further guesses for 15 minutes, then longer; the correct PIN still works.

## Realtime approach

Serverless-friendly polling: all game state lives in Postgres; phones poll `/api/state`
every 1s during a question (1.5–2s otherwise), the host polls every 0.7s. Every response
carries the server time so all countdowns are in sync. Each question starts with a 4s
"get ready" intro, so every phone has the question before answers open.
Scoring (Kahoot formula): correct = `round(1000 × (1 − elapsed/limit/2))`, wrong/poll = 0.

## Question JSON format

```json
{
  "questions": [
    { "type": "mc", "text": "שאלה?", "answers": ["א", "ב", "ג", "ד"], "correct": "א", "timeLimit": 20 },
    { "type": "mc", "text": "כמה נכונות", "answers": ["א", "ב", "ג"], "correct": [0, 2] },
    { "type": "tf", "text": "נכון או לא?", "correct": 0 },
    { "type": "poll", "text": "הצבעה", "answers": ["כן", "לא"] }
  ]
}
```

`correct` may be an index (0-based), the answer text, or a list of either. 2–4 answers.
Default questions live in `src/lib/sample-questions.ts` (seeded on first start).

## Load test

```bash
BASE=http://localhost:3000 PIN=1234 PLAYERS=80 node scripts/loadtest.mjs
```
