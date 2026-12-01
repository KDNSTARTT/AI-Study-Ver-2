# AI Study

A web app that helps university students study and prepare for exams with AI. Upload your
course material, and the app turns it into structured study content: an analysis, a lesson,
flashcards, quizzes and mini games. Built as a university capstone project.

Source-only repository: application code, SQL and message catalogs. Project docs, plans and
reference material are intentionally not published here.

## Features

- **Courses and materials** — organize study by course; upload PDF/DOCX or paste text, and the
  document text is extracted for AI processing.
- **AI material analysis** — summary, topics, keywords, key concepts and review questions
  generated from the uploaded material.
- **Lessons** — AI-generated lesson sections you can edit; regenerating over edited content asks
  for confirmation first.
- **Flashcards** — AI-generated decks reviewed with an SM-2 spaced-repetition schedule
  (Again / Hard / Good / Easy).
- **Quizzes** — multiple choice, true/false and fill in the blank, scored on the server.
  Attempts are append-only and never edited.
- **Adaptive review** — cards come back when they are due, and repeated mistakes are derived into
  a daily focus.
- **AI tutor chat** — ask follow-up questions about your own material; replies come from the
  server-side gateway, grounded in your material and rate-limited per user (20 turns per hour).
- **Mini games** — match & pair, fill the gap and quick challenge rounds built from your material.
- **Study plan and tracking** — weekly plan entries, manual tasks, course milestones, deadlines and
  progress charts.
- **Gamification** — XP and study streaks derived from real study activity.
- **Shared library** — browse and download documents by school and subject, upload your own
  (accepted uploads earn XP, capped per day), with a download-credits wallet.
- **Bilingual UI** — Vietnamese (default) and English.

Every piece of AI-generated content is user-editable, and each row records its source
(`ai`, `ai_edited` or `manual`).

## Tech stack

- **Next.js 16** (App Router, TypeScript, Tailwind CSS 4)
- **Cloudflare D1** — SQLite database, accessed over the D1 REST API from the server
- **Cloudflare R2** — object storage for material files and rendered PDF page previews, over the
  S3-compatible API
- **Self-built email + password auth** — sessions in D1, sign-up email OTP, password reset, and a
  Google OAuth Authorization Code flow with PKCE
- **AI Gateway** — a single server-side module (`src/lib/ai/`) that talks to any
  OpenAI-compatible chat completions endpoint and validates every reply against zod schemas
- **next-intl** for i18n, **Vitest** for tests

There is no client-facing database endpoint. D1/R2 credentials and AI keys exist only on the
server, and every data-layer statement is scoped by the session user.

## Getting started

Requires Node.js 20.9 or newer.

```bash
npm install
cp .env.example .env.local   # then fill in the values
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Two modes

The app picks its data provider from the environment:

- **Mock mode** (no D1 variables set) — an in-memory provider with sample data and no auth gate.
  Every page works, nothing persists. This is the quickest way to look around.
- **D1 mode** (the three `CLOUDFLARE_*` D1 variables set) — real mode: sign-in is required, data is
  isolated per user, and material files go to R2.

`npm run dev` connects to whatever database the D1 variables point at. There is no local D1
emulator wired up here, so treat that database as real.

### Environment variables

See `.env.example` for the annotated list.

| Variable | Required for | Purpose |
| --- | --- | --- |
| `CLOUDFLARE_ACCOUNT_ID` | D1 mode, R2 | Cloudflare account id |
| `CLOUDFLARE_D1_DATABASE_ID` | D1 mode | D1 database id |
| `CLOUDFLARE_D1_API_TOKEN` | D1 mode | D1 REST API token (Bearer) |
| `CLOUDFLARE_R2_BUCKET` | uploads | R2 bucket name |
| `CLOUDFLARE_R2_ACCESS_KEY_ID` | uploads | R2 Access Key id |
| `CLOUDFLARE_R2_SECRET_ACCESS_KEY` | uploads | R2 secret Access Key |
| `AI_BASE_URL` | AI features | OpenAI-compatible root, e.g. `https://host/v1` |
| `AI_API_KEY` | AI features | AI provider key (server-side only) |
| `AI_MODEL` | AI features | Main model name |
| `AI_MODEL_FAST` | AI features | Faster/cheaper model for lighter tasks |
| `RESEND_API_KEY` | email | Resend API key for OTP and reset mail |
| `EMAIL_FROM` | email | From address |
| `APP_BASE_URL` | production | Absolute origin used inside email links |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google sign-in | OAuth client; the button stays hidden until the id exists |

In production, D1 and R2 variables and `APP_BASE_URL` are required and a missing value throws
instead of half-serving. In development, email delivery that fails (including the Resend sandbox,
which only delivers to the account owner) prints the message body, so OTP and reset flows stay
verifiable locally.

## Database

SQL lives in `cloudflare/d1/`:

- `schema.sql` — the canonical full schema, for a fresh database
- `seed-catalogs.sql` — curated school and subject catalogs (idempotent, safe to re-run)
- `upgrade-phase*.sql` — incremental upgrades applied to an existing database

Apply them with the Wrangler CLI, for example:

```bash
npx wrangler d1 execute <database-name> --remote --file cloudflare/d1/schema.sql
npx wrangler d1 execute <database-name> --remote --file cloudflare/d1/seed-catalogs.sql
```

`supabase/migrations/` is kept as the historical Postgres source the D1 schema was translated
from; the running app does not use it.

## Scripts

```bash
npm run dev       # start the dev server
npm run build     # production build
npm run start     # run the production build
npm run lint      # eslint
npm test          # vitest (run once)
npm run library:render-previews   # render library PDF page previews into R2
```

`library:render-previews` needs the D1 and R2 variables. During local development the app also
schedules preview rendering itself, so the script is mainly for manual runs and for environments
without a scheduler.

## Project structure

```
src/
  app/              # routes (App Router) and layouts
  components/       # UI components
  lib/
    ai/             # AI gateway: config, chat, prompts, zod schemas
    actions/        # server actions
    auth/           # self-built auth: sessions, password, email normalization
    cloudflare/     # D1 provider, D1/R2 clients, library PDF pipeline
    email/          # Resend transport and templates
    mock/           # in-memory provider for mock mode
    types.ts        # data contract
  instrumentation.ts  # dev-only library preview scheduler
cloudflare/d1/      # schema, seeds and incremental upgrades
messages/           # vi / en message catalogs
scripts/            # one-off and maintenance scripts
supabase/migrations/  # historical Postgres migrations (not used at runtime)
```

## Notes

- Outcome data (quiz attempts, study sessions, XP ledger) is append-only; metrics only move
  through real study activity.
- All AI calls go through `src/lib/ai/`, always server-side, and replies are parsed against zod
  schemas before they reach the database.
