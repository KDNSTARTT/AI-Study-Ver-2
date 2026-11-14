-- AI Study — 0001_init.sql (Phase 2)
-- Full schema: 13 tables + RLS + handle_new_user trigger + private storage bucket.
--
-- How to apply:
--   Supabase Dashboard → SQL editor → paste this file → Run
--   (or: supabase db push, if the CLI is linked to the project)
--
-- Conventions:
--   - Every per-user table carries user_id uuid referencing auth.users(id)
--     on delete cascade, with per-operation RLS policies (user_id = auth.uid()).
--   - Enum-like columns are text + CHECK (easy to extend).
--   - Append-only outcome data (xp_ledger, quiz_attempts, study_sessions) has
--     INSERT + SELECT policies only — no UPDATE/DELETE path exists.
--   - Storage: private bucket "materials"; objects live under "<user_id>/..."
--     and policies match on the first folder segment.

-- ============================================================ profiles

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  locale text not null default 'vi',
  xp integer not null default 0,
  streak_current integer not null default 0,
  streak_longest integer not null default 0,
  last_active_date date
);

alter table public.profiles enable row level security;

create policy "profiles_select_own" on public.profiles
  for select to authenticated using (id = auth.uid());
create policy "profiles_update_own" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
-- no insert/delete policies: rows are created by the trigger below and die with the auth user

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, display_name, locale)
  values (
    new.id,
    coalesce(
      new.raw_user_meta_data ->> 'full_name',
      new.raw_user_meta_data ->> 'name',
      split_part(coalesce(new.email, 'student'), '@', 1)
    ),
    'vi'
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================================ courses

create table public.courses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  code text,
  color text not null default 'primary' check (color in ('primary', 'amber', 'green')),
  goal text not null default '',
  exam_date timestamptz not null,
  description text not null default '',
  created_at timestamptz not null default now()
);

alter table public.courses enable row level security;

create policy "courses_select_own" on public.courses
  for select to authenticated using (user_id = auth.uid());
create policy "courses_insert_own" on public.courses
  for insert to authenticated with check (user_id = auth.uid());
create policy "courses_update_own" on public.courses
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "courses_delete_own" on public.courses
  for delete to authenticated using (user_id = auth.uid());

-- ============================================================ materials

create table public.materials (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  course_id uuid not null references public.courses (id) on delete cascade,
  name text not null,
  type text not null check (type in ('pdf', 'docx', 'txt', 'paste')),
  -- pending = uploaded (text extracted), awaiting AI analysis (Phase 3)
  status text not null default 'pending' check (status in ('pending', 'processing', 'analyzed', 'error')),
  -- paste materials have no file, so no storage_path
  storage_path text,
  -- extracted text, the input for Phase 3 AI analysis
  raw_text text,
  pages integer,
  word_count integer,
  error_message text,
  uploaded_at timestamptz not null default now()
);

alter table public.materials enable row level security;

create policy "materials_select_own" on public.materials
  for select to authenticated using (user_id = auth.uid());
create policy "materials_insert_own" on public.materials
  for insert to authenticated with check (user_id = auth.uid());
create policy "materials_update_own" on public.materials
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "materials_delete_own" on public.materials
  for delete to authenticated using (user_id = auth.uid());

create index materials_course_id_idx on public.materials (course_id);
create index materials_user_uploaded_idx on public.materials (user_id, uploaded_at desc);

-- ============================================================ material_analyses

create table public.material_analyses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  material_id uuid not null references public.materials (id) on delete cascade,
  summary text not null default '',
  topics jsonb not null default '[]',
  key_concepts jsonb not null default '[]',
  keywords jsonb not null default '[]',
  review_questions jsonb not null default '[]',
  generated_at timestamptz not null default now()
);

alter table public.material_analyses enable row level security;

create policy "material_analyses_select_own" on public.material_analyses
  for select to authenticated using (user_id = auth.uid());
create policy "material_analyses_insert_own" on public.material_analyses
  for insert to authenticated with check (user_id = auth.uid());
create policy "material_analyses_update_own" on public.material_analyses
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "material_analyses_delete_own" on public.material_analyses
  for delete to authenticated using (user_id = auth.uid());
-- (updatable: the analysis is regenerable)

create index material_analyses_material_id_idx on public.material_analyses (material_id);

-- ============================================================ lessons

create table public.lessons (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  course_id uuid not null references public.courses (id) on delete cascade,
  material_id uuid not null references public.materials (id) on delete cascade,
  title text not null,
  summary text not null default '',
  estimated_minutes integer not null default 0,
  -- array of { heading, paragraphs: string[], keyPoints: string[] }
  sections jsonb not null default '[]',
  -- user edits write these same columns and flip source to 'ai_edited'
  source text not null default 'ai' check (source in ('ai', 'manual', 'ai_edited')),
  created_at timestamptz not null default now()
);

alter table public.lessons enable row level security;

create policy "lessons_select_own" on public.lessons
  for select to authenticated using (user_id = auth.uid());
create policy "lessons_insert_own" on public.lessons
  for insert to authenticated with check (user_id = auth.uid());
create policy "lessons_update_own" on public.lessons
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "lessons_delete_own" on public.lessons
  for delete to authenticated using (user_id = auth.uid());

create index lessons_course_id_idx on public.lessons (course_id);
create index lessons_material_id_idx on public.lessons (material_id);

-- ============================================================ flashcards

create table public.flashcards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  course_id uuid not null references public.courses (id) on delete cascade,
  lesson_id uuid references public.lessons (id) on delete set null,
  front text not null,
  back text not null,
  topic text not null default '',
  tags text[] not null default '{}',
  source text not null default 'ai' check (source in ('ai', 'manual', 'ai_edited')),
  -- simplified SM-2 state (Phase 4 wires the review loop)
  ease real not null default 2.5,
  interval_days integer not null default 0,
  due_at timestamptz not null default now(),
  reps integer not null default 0,
  lapses integer not null default 0
);

alter table public.flashcards enable row level security;

create policy "flashcards_select_own" on public.flashcards
  for select to authenticated using (user_id = auth.uid());
create policy "flashcards_insert_own" on public.flashcards
  for insert to authenticated with check (user_id = auth.uid());
create policy "flashcards_update_own" on public.flashcards
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "flashcards_delete_own" on public.flashcards
  for delete to authenticated using (user_id = auth.uid());

create index flashcards_course_id_idx on public.flashcards (course_id);
create index flashcards_lesson_id_idx on public.flashcards (lesson_id);
create index flashcards_user_due_idx on public.flashcards (user_id, due_at);

-- ============================================================ quizzes

create table public.quizzes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  course_id uuid not null references public.courses (id) on delete cascade,
  lesson_id uuid references public.lessons (id) on delete set null,
  title text not null,
  -- array of questions: { id, type: mcq|true_false|fill, prompt, options?, answer, explanation, topic }
  questions jsonb not null default '[]',
  source text not null default 'ai' check (source in ('ai', 'manual', 'ai_edited')),
  created_at timestamptz not null default now()
);

alter table public.quizzes enable row level security;

create policy "quizzes_select_own" on public.quizzes
  for select to authenticated using (user_id = auth.uid());
create policy "quizzes_insert_own" on public.quizzes
  for insert to authenticated with check (user_id = auth.uid());
create policy "quizzes_update_own" on public.quizzes
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "quizzes_delete_own" on public.quizzes
  for delete to authenticated using (user_id = auth.uid());

create index quizzes_course_id_idx on public.quizzes (course_id);
create index quizzes_lesson_id_idx on public.quizzes (lesson_id);

-- ============================================================ quiz_attempts (append-only)

create table public.quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  quiz_id uuid not null references public.quizzes (id) on delete cascade,
  course_id uuid not null references public.courses (id) on delete cascade,
  score_pct real not null,
  correct_count integer not null,
  total_count integer not null,
  -- array of { questionId, given, correct }
  per_question jsonb not null default '[]',
  completed_at timestamptz not null default now()
);

alter table public.quiz_attempts enable row level security;

-- append-only: select + insert only, no update/delete path
create policy "quiz_attempts_select_own" on public.quiz_attempts
  for select to authenticated using (user_id = auth.uid());
create policy "quiz_attempts_insert_own" on public.quiz_attempts
  for insert to authenticated with check (user_id = auth.uid());

create index quiz_attempts_quiz_id_idx on public.quiz_attempts (quiz_id);
create index quiz_attempts_course_id_idx on public.quiz_attempts (course_id);
create index quiz_attempts_user_completed_idx on public.quiz_attempts (user_id, completed_at desc);

-- ============================================================ knowledge_gaps

create table public.knowledge_gaps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  course_id uuid not null references public.courses (id) on delete cascade,
  topic text not null,
  accuracy_pct real not null default 0,
  severity text not null default 'low' check (severity in ('high', 'medium', 'low')),
  status text not null default 'open' check (status in ('open', 'mastered')),
  last_seen_at timestamptz not null default now()
);

alter table public.knowledge_gaps enable row level security;

create policy "knowledge_gaps_select_own" on public.knowledge_gaps
  for select to authenticated using (user_id = auth.uid());
create policy "knowledge_gaps_insert_own" on public.knowledge_gaps
  for insert to authenticated with check (user_id = auth.uid());
create policy "knowledge_gaps_update_own" on public.knowledge_gaps
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "knowledge_gaps_delete_own" on public.knowledge_gaps
  for delete to authenticated using (user_id = auth.uid());

create index knowledge_gaps_course_id_idx on public.knowledge_gaps (course_id);
-- Phase 4 recomputes gaps per topic: one row per (user, course, topic)
create unique index knowledge_gaps_unique_topic_idx on public.knowledge_gaps (user_id, course_id, topic);

-- ============================================================ tasks

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  course_id uuid references public.courses (id) on delete set null,
  title text not null,
  deadline timestamptz not null,
  priority integer not null default 3 check (priority between 1 and 5),
  difficulty integer not null default 3 check (difficulty between 1 and 5),
  estimated_minutes integer not null default 30,
  status text not null default 'todo' check (status in ('todo', 'in_progress', 'done')),
  created_at timestamptz not null default now()
);

alter table public.tasks enable row level security;

create policy "tasks_select_own" on public.tasks
  for select to authenticated using (user_id = auth.uid());
create policy "tasks_insert_own" on public.tasks
  for insert to authenticated with check (user_id = auth.uid());
create policy "tasks_update_own" on public.tasks
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "tasks_delete_own" on public.tasks
  for delete to authenticated using (user_id = auth.uid());

create index tasks_course_id_idx on public.tasks (course_id);
create index tasks_user_deadline_idx on public.tasks (user_id, deadline);

-- ============================================================ study_plan_entries

create table public.study_plan_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  date date not null,
  activity text not null check (activity in ('lesson', 'flashcards', 'quiz', 'review')),
  title text not null,
  course_id uuid references public.courses (id) on delete set null,
  planned_minutes integer not null default 30,
  status text not null default 'planned' check (status in ('planned', 'done', 'missed')),
  created_at timestamptz not null default now()
);

alter table public.study_plan_entries enable row level security;

create policy "study_plan_entries_select_own" on public.study_plan_entries
  for select to authenticated using (user_id = auth.uid());
create policy "study_plan_entries_insert_own" on public.study_plan_entries
  for insert to authenticated with check (user_id = auth.uid());
create policy "study_plan_entries_update_own" on public.study_plan_entries
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "study_plan_entries_delete_own" on public.study_plan_entries
  for delete to authenticated using (user_id = auth.uid());

create index study_plan_entries_course_id_idx on public.study_plan_entries (course_id);
create index study_plan_entries_user_date_idx on public.study_plan_entries (user_id, date);

-- ============================================================ study_sessions (append-only)

create table public.study_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  course_id uuid references public.courses (id) on delete set null,
  kind text not null check (kind in ('lesson', 'quiz', 'flashcards', 'review', 'minigame')),
  started_at timestamptz not null default now(),
  minutes integer not null default 0,
  meta jsonb not null default '{}'
);

alter table public.study_sessions enable row level security;

-- append-only: select + insert only, no update/delete path
create policy "study_sessions_select_own" on public.study_sessions
  for select to authenticated using (user_id = auth.uid());
create policy "study_sessions_insert_own" on public.study_sessions
  for insert to authenticated with check (user_id = auth.uid());

create index study_sessions_course_id_idx on public.study_sessions (course_id);
create index study_sessions_user_started_idx on public.study_sessions (user_id, started_at desc);

-- ============================================================ xp_ledger (append-only)

create table public.xp_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  amount integer not null,
  -- what awarded it: quiz, lesson, review, minigame, ...
  source text not null,
  description text,
  awarded_at timestamptz not null default now()
);

alter table public.xp_ledger enable row level security;

-- append-only: select + insert only, no update/delete path
create policy "xp_ledger_select_own" on public.xp_ledger
  for select to authenticated using (user_id = auth.uid());
create policy "xp_ledger_insert_own" on public.xp_ledger
  for insert to authenticated with check (user_id = auth.uid());

create index xp_ledger_user_awarded_idx on public.xp_ledger (user_id, awarded_at desc);

-- ============================================================ storage

-- Private bucket for uploaded material files. Phase 2 uploads only;
-- serving (signed URLs) arrives with Phase 3 AI analysis.
insert into storage.buckets (id, name, public)
values ('materials', 'materials', false)
on conflict (id) do nothing;

-- Object path convention: "<user_id>/<course_id>/<file>" — the first folder
-- segment must equal the caller's uid, which makes every object owner-only.
create policy "materials_objects_select_own" on storage.objects
  for select to authenticated
  using (bucket_id = 'materials' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "materials_objects_insert_own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'materials' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "materials_objects_delete_own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'materials' and (storage.foldername(name))[1] = auth.uid()::text);
