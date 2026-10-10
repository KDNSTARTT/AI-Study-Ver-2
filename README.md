# AI Study

A web app that helps university students study and prepare for exams with AI. Upload your
course material, and the app turns it into structured study content: an analysis, a lesson,
flashcards and a quiz.

Built as a university capstone project.

## Features

- **Courses and materials** — organize study by course; upload PDF/DOCX or paste text, and
  the document text is extracted for AI processing.
- **AI material analysis** — summary, topics, keywords, key concepts and review questions,
  generated from the uploaded material.
- **Lessons** — AI-generated lesson sections you can edit; regenerate with a confirmation
  guard when you have edited the content.
- **Flashcards** — AI-generated decks reviewed with an SM-2 spaced-repetition schedule
  (Again / Hard / Good / Easy).
- **Quizzes** — multiple choice, true/false and fill in the blank, scored on the server;
  attempts are recorded and never edited.
- **Adaptive review** — cards come back when they are due, and the app derives the topics
  you keep getting wrong into a daily focus.
- **AI tutor chat** — ask follow-up questions about your material; replies stream from the
  server-side gateway and are rate-limited per user.
- **Mini games** — quick rounds built from your own material for low-effort practice.
- **Gamification** — XP and study streaks on the dashboard.
- **Dashboard, plan and progress** — deadlines, weekly plan, tasks and progress charts.
- **Bilingual UI** — Vietnamese (default) and English.

Every piece of AI-generated content is user-editable, and each row tracks its source
(`ai`, `ai_edited` or `manual`).

## Tech stack

- **Next.js** (App Router, TypeScript, Tailwind CSS)
- **Supabase** — Postgres, Auth, Storage, with row-level security on every table
- **AI Gateway** — a single server-side module (`src/lib/ai/`) that talks to an
  OpenAI-compatible chat completions endpoint and validates every reply against zod schemas
- **next-intl** for i18n, **Vitest** for tests

## Getting started

```bash
npm install
cp .env.example .env.local   # then fill in the values
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Environment variables

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase publishable (anon) key |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase secret key (server-side only) |
| `AI_BASE_URL` | OpenAI-compatible chat completions base URL |
| `AI_API_KEY` | AI provider key (server-side only) |
| `AI_MODEL` | Main model name |
| `AI_MODEL_FAST` | Faster/cheaper model for lighter tasks |

The app runs in **mock mode** when `NEXT_PUBLIC_SUPABASE_URL` is unset — an in-memory
provider with sample data and no auth gate, useful for development and demos. When it is
set, the app runs in **real mode**: sign-in is required and all data is isolated per user
through row-level security.

AI keys never reach the client: every AI call goes through the server-side gateway.

### Database

SQL migrations live in `supabase/migrations/`. Apply them to your Supabase project (SQL
editor or the Supabase CLI) before using real mode.

## Scripts

```bash
npm run dev      # start the dev server
npm run build    # production build
npm run start    # run the production build
npm run lint     # eslint
npm test         # vitest (run once)
```

## Project structure

```
src/
  app/            # routes (App Router) and layouts
  components/     # UI components
  lib/
    ai/           # AI gateway: config, chat, prompts, zod schemas
    actions/      # server actions
    supabase/     # clients, mappers, data provider
    mock/         # in-memory provider for mock mode
    types.ts      # data contract
supabase/
  migrations/     # schema, row-level security, storage bucket
messages/         # vi / en message catalogs
```
