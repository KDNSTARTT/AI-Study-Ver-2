-- AI Study — Cloudflare D1 schema (full-migration branch, phase 8 + phase 9)
-- SQLite translation of supabase/migrations 0001_init + 0002_grants +
-- 0003_security_hardening + 0004_ownership_policies + 0005_tutor_conversations
-- + 0006_outcome_value_guards, plus the self-built auth tables (users,
-- auth_sessions) that replace Supabase Auth, and the phase 9 tables (9a auth
-- hardening: password_resets / email_otp / auth_identities + users.email_verified;
-- 9c library: schools / subjects / library_documents / library_downloads /
-- download_grants / document_reports). Applies to a FRESH set of app
-- tables only (phase 8 is a fresh start: the pre-phase-8 app tables are
-- dropped after a `wrangler d1 export` backup — old rows carry Supabase auth
-- UUIDs and would be orphans). Apply with:
--   npx wrangler d1 execute <database> --remote --file cloudflare/d1/schema.sql
--   (after dropping the old app tables — keep _cf_KV, it is platform-owned)
-- The curated catalogs are seeded from cloudflare/d1/seed-catalogs.sql
-- (idempotent: insert or ignore). The live pre-phase-9 database was upgraded
-- by the incremental cloudflare/d1/upgrade-phase9.sql (applied once);
-- schema.sql stays the canonical full schema.
--
-- Type and feature mapping (Postgres -> SQLite):
--   uuid                       -> TEXT. gen_random_uuid() defaults are dropped;
--                                 ids are generated in code (crypto.randomUUID()).
--   jsonb                      -> TEXT holding JSON, parsed/serialized by the
--                                 provider mappers.
--   timestamptz                -> TEXT ISO-8601, written by ONE convention only:
--                                 new Date().toISOString() (Z suffix) — the Z form
--                                 sorts lexicographically, so ordering keys like
--                                 updated_at DESC keep working.
--   date                       -> TEXT "YYYY-MM-DD" (same lexicographic ordering).
--   text[] (flashcards.tags)   -> TEXT holding a JSON array ('{}' -> '[]').
--   real / integer             -> REAL / INTEGER.
--   default now()              -> dropped; the provider always writes the
--                                 timestamp explicitly.
--   char_length                -> length.
--   public. schema qualifier   -> dropped (D1 has no schemas).
--
-- Dropped BY DESIGN — their job moved:
--   RLS policies + grants (0002)  -> provider-side scoping: every SELECT/UPDATE/
--                                   DELETE carries WHERE user_id = <session user>,
--                                   every INSERT sets user_id from the session,
--                                   and inserts carrying a caller-supplied
--                                   course_id verify the parent course belongs to
--                                   the user (the 0004/0005 policy class). The
--                                   cross-user isolation suite
--                                   (src/lib/cloudflare/isolation.test.ts) is the
--                                   automated replacement for RLS.
--   handle_new_user trigger       -> signUpAction creates the users row (and the
--                                   profile bootstrap stays lazy on first read).
--   Storage bucket + object       -> R2 (S3-compatible API, SigV4): the
--                                   provider's defaultUploadMaterialFile PUTs
--                                   the file; the row keeps only storage_path.
--   policies (0001 tail)
--   tutor_messages_shape_ok       -> NOT reproducible: SQLite CHECK constraints
--   (0005 function)                  cannot contain subqueries. The <=400 turns /
--                                   role in (user, assistant) / content 1..8000
--                                   chars shape check lives in the D1 provider's
--                                   write path; the column keeps only
--                                   NOT NULL DEFAULT '[]'.
--
-- Ported directly:
--   Every enum CHECK (color, type, status, source, severity, kind, activity,
--   priority, difficulty), the 0003 length caps (courses.name <= 2000,
--   courses.goal <= 10000, materials.raw_text <= 1000000; NOT VALID is a
--   Postgres migration mechanic with no meaning on a fresh database),
--   the 0006 outcome-value guards (xp_ledger amount bound to
--   XP_PER_SESSION_KIND, study_sessions.minutes 1..120, quiz_attempts
--   server-scoring invariants; inline in CREATE TABLE here — on Postgres they
--   were added NOT VALID because legacy rows existed, D1 tables start empty),
--   tutor_conversations.title 1..200, and every app-table FK with its
--   ON DELETE action. FKs from the APP-DATA tables to users are NOT added:
--   their user_id columns stay plain TEXT (parent-ownership probes + the
--   isolation suite are the guard, same as the trial; adding the FK
--   everywhere is a schema churn no phase has needed). The
--   session/token/identity class is the recorded exception — those rows must
--   never outlive their account, so they reference users with
--   ON DELETE CASCADE: auth_sessions (phase 8), and phase 9a's
--   password_resets / email_otp / auth_identities (the plan's phase 9 FK
--   decision, extending this header exception in Task 2 — not a silent
--   deviation). Phase 10 password_change_requests cascade via auth_sessions.
--   Library rows are app-data again: their user_id is plain
--   TEXT; their real FKs point at the catalog tables (schools / subjects —
--   no ON DELETE action, so a catalog entry still referenced by a document
--   cannot be deleted; catalogs are edited, not deleted, at pilot scale)
--   and at the document itself (library_downloads / document_reports
--   CASCADE with the recorded caveat: there is NO document-delete path at
--   pilot scale — removal flips library_documents.status; any future
--   delete feature must change this FK action first, or the append-only
--   download rows cascade away and wallets inflate).
--   Foreign-key enforcement relies on D1's default (on); the in-memory test
--   harness sets the pragma explicitly.
--
-- D1-only divergence (deliberate strengthening — never describe it as a port
-- of 0003): unique index xp_ledger_double_award_guard on
-- (user_id, source, description). Postgres has no such constraint; its
-- double-award guard is app-level select-then-insert (supabase provider's
-- awardXp). The D1 index closes that race window and backs
-- INSERT ... ON CONFLICT DO NOTHING in the D1 provider.

-- ============================================================ users (auth)

create table users (
  id text primary key,
  email text not null,
  password_hash text not null,
  full_name text not null default '',
  created_at text not null,
  -- phase 9a: 0 until the sign-up OTP verifies the address; a Google-created
  -- user starts at 1 (Google verified the email before issuing the account).
  email_verified integer not null default 0
);

create unique index users_email_uniq on users (email);

-- ============================================================ auth_sessions

create table auth_sessions (
  id text primary key,
  user_id text not null references users (id) on delete cascade,
  token_hash text not null,
  created_at text not null,
  expires_at text not null
);

create unique index auth_sessions_token_hash_uniq on auth_sessions (token_hash);
create index auth_sessions_user_id_idx on auth_sessions (user_id);
create index auth_sessions_expires_idx on auth_sessions (expires_at);

create table password_change_requests (
  session_id text primary key not null references auth_sessions (id) on delete cascade,
  request_id text not null,
  code_hash text not null,
  current_password_hash text not null,
  new_password_hash text not null,
  attempts integer not null default 0,
  expires_at text not null
);

-- ============================================================ phase 9a auth (resets / otp / identities)
--
-- The same class as auth_sessions: a token/code/identity row never outlives
-- its account (FK to users, ON DELETE CASCADE). Tokens and codes are stored
-- ONLY as SHA-256 hashes; single-use means the row is deleted on success
-- (the auth core, phase 9a Task 3/4).

create table password_resets (
  id text primary key,
  user_id text not null references users (id) on delete cascade,
  token_hash text not null,
  created_at text not null,
  expires_at text not null
);

create unique index password_resets_token_hash_uniq on password_resets (token_hash);
create index password_resets_expires_idx on password_resets (expires_at);

create table email_otp (
  id text primary key,
  user_id text not null references users (id) on delete cascade,
  code_hash text not null,
  attempts integer not null default 0,
  created_at text not null,
  expires_at text not null
);

-- One live row per user — a new send replaces the old one — stated at the
-- database level so a resend bug can never accumulate rows.
create unique index email_otp_user_id_uniq on email_otp (user_id);
create index email_otp_expires_idx on email_otp (expires_at);

create table auth_identities (
  id text primary key,
  user_id text not null references users (id) on delete cascade,
  provider text not null,
  provider_sub text not null,
  created_at text not null
);

-- One identity per provider account: the key the Google OAuth callback
-- links (or finds) an account by.
create unique index auth_identities_provider_sub_uniq on auth_identities (provider, provider_sub);
create index auth_identities_user_id_idx on auth_identities (user_id);

-- ============================================================ profiles

create table profiles (
  id text primary key,
  display_name text not null default '',
  locale text not null default 'vi',
  xp integer not null default 0,
  streak_current integer not null default 0,
  streak_longest integer not null default 0,
  last_active_date text
);

-- ============================================================ courses

create table courses (
  id text primary key,
  user_id text not null,
  name text not null constraint courses_name_max_len check (length(name) <= 2000),
  code text,
  color text not null default 'primary' check (color in ('primary', 'amber', 'green')),
  goal text not null default '' constraint courses_goal_max_len check (length(goal) <= 10000),
  exam_date text not null, -- retired by Phase 10; new writes use an empty string
  description text not null default '',
  created_at text not null
);

create table course_milestones (
  id text primary key,
  user_id text not null,
  course_id text not null references courses (id) on delete cascade,
  name text check (name is null or length(trim(name)) between 1 and 120),
  due_at text not null,
  calendar_day text
);
create index course_milestones_owner_course_due on course_milestones (user_id, course_id, due_at);

-- ============================================================ materials

create table materials (
  id text primary key,
  user_id text not null,
  course_id text not null references courses (id) on delete cascade,
  name text not null,
  type text not null check (type in ('pdf', 'docx', 'txt', 'paste')),
  status text not null default 'pending' check (status in ('pending', 'processing', 'analyzed', 'error')),
  storage_path text,
  raw_text text constraint materials_raw_text_max_len check (raw_text is null or length(raw_text) <= 1000000),
  pages integer,
  word_count integer,
  error_message text,
  uploaded_at text not null
);

create index materials_course_id_idx on materials (course_id);
create index materials_user_uploaded_idx on materials (user_id, uploaded_at desc);

-- ============================================================ material_analyses

create table material_analyses (
  id text primary key,
  user_id text not null,
  material_id text not null references materials (id) on delete cascade,
  summary text not null default '',
  topics text not null default '[]',
  key_concepts text not null default '[]',
  keywords text not null default '[]',
  review_questions text not null default '[]',
  generated_at text not null
);

create index material_analyses_material_id_idx on material_analyses (material_id);
create unique index material_analyses_material_id_uniq on material_analyses (material_id);

-- ============================================================ lessons

create table lessons (
  id text primary key,
  user_id text not null,
  course_id text not null references courses (id) on delete cascade,
  material_id text not null references materials (id) on delete cascade,
  title text not null,
  summary text not null default '',
  estimated_minutes integer not null default 0,
  sections text not null default '[]',
  source text not null default 'ai' check (source in ('ai', 'manual', 'ai_edited')),
  created_at text not null
);

create index lessons_course_id_idx on lessons (course_id);
create index lessons_material_id_idx on lessons (material_id);

-- ============================================================ flashcards

create table flashcards (
  id text primary key,
  user_id text not null,
  course_id text not null references courses (id) on delete cascade,
  lesson_id text references lessons (id) on delete set null,
  front text not null,
  back text not null,
  topic text not null default '',
  tags text not null default '[]',
  source text not null default 'ai' check (source in ('ai', 'manual', 'ai_edited')),
  ease real not null default 2.5,
  interval_days integer not null default 0,
  due_at text not null,
  reps integer not null default 0,
  lapses integer not null default 0
);

create index flashcards_course_id_idx on flashcards (course_id);
create index flashcards_lesson_id_idx on flashcards (lesson_id);
create index flashcards_user_due_idx on flashcards (user_id, due_at);

-- ============================================================ quizzes

create table quizzes (
  id text primary key,
  user_id text not null,
  course_id text not null references courses (id) on delete cascade,
  lesson_id text references lessons (id) on delete set null,
  title text not null,
  questions text not null default '[]',
  source text not null default 'ai' check (source in ('ai', 'manual', 'ai_edited')),
  created_at text not null,
  version integer not null default 0
);

create index quizzes_course_id_idx on quizzes (course_id);
create index quizzes_lesson_id_idx on quizzes (lesson_id);

-- ============================================================ quiz_attempts (append-only)

create table quiz_attempts (
  id text primary key,
  user_id text not null,
  quiz_id text not null,
  course_id text not null,
  score_pct real not null,
  correct_count integer not null,
  total_count integer not null,
  per_question text not null default '[]',
  completed_at text not null,
  -- 0006 port: server-side scoring invariants (src/lib/actions/quiz.ts).
  constraint quiz_attempt_counts_consistent check (
    score_pct >= 0 and score_pct <= 100
    and total_count between 1 and 1000
    and correct_count >= 0
    and correct_count <= total_count
  )
);

create index quiz_attempts_quiz_id_idx on quiz_attempts (quiz_id);
create index quiz_attempts_course_id_idx on quiz_attempts (course_id);
create index quiz_attempts_user_completed_idx on quiz_attempts (user_id, completed_at desc);

-- ============================================================ knowledge_gaps

create table knowledge_gaps (
  id text primary key,
  user_id text not null,
  course_id text not null references courses (id) on delete cascade,
  topic text not null,
  accuracy_pct real not null default 0,
  severity text not null default 'low' check (severity in ('high', 'medium', 'low')),
  status text not null default 'open' check (status in ('open', 'mastered')),
  last_seen_at text not null
);

create index knowledge_gaps_course_id_idx on knowledge_gaps (course_id);
create unique index knowledge_gaps_unique_topic_idx on knowledge_gaps (user_id, course_id, topic);

-- ============================================================ tasks

create table tasks (
  id text primary key,
  user_id text not null,
  course_id text references courses (id) on delete set null,
  title text not null,
  deadline text not null,
  priority integer not null default 3 check (priority between 1 and 5),
  difficulty integer not null default 3 check (difficulty between 1 and 5),
  estimated_minutes integer not null default 30,
  status text not null default 'todo' check (status in ('todo', 'in_progress', 'done')),
  created_at text not null
);

create index tasks_course_id_idx on tasks (course_id);
create index tasks_user_deadline_idx on tasks (user_id, deadline);

-- ============================================================ study_plan_entries

create table study_plan_entries (
  id text primary key,
  user_id text not null,
  date text not null,
  activity text not null check (activity in ('lesson', 'flashcards', 'quiz', 'review')),
  title text not null,
  course_id text references courses (id) on delete set null,
  planned_minutes integer not null default 30,
  status text not null default 'planned' check (status in ('planned', 'done', 'missed')),
  created_at text not null,
  lesson_id text references lessons (id) on delete set null
    check (lesson_id is null or activity in ('lesson', 'flashcards')),
  quiz_id text references quizzes (id) on delete set null
    check (quiz_id is null or (activity = 'quiz' and lesson_id is null)),
  completed_automatically integer not null default 0
    check (completed_automatically = 0 or (completed_automatically = 1 and status = 'done'))
);

create index study_plan_entries_course_id_idx on study_plan_entries (course_id);
create index study_plan_entries_user_date_idx on study_plan_entries (user_id, date);
create index study_plan_entries_lesson_link_idx on study_plan_entries (lesson_id) where lesson_id is not null;
create index study_plan_entries_quiz_link_idx on study_plan_entries (quiz_id) where quiz_id is not null;

-- ============================================================ study_sessions (append-only)

create table study_sessions (
  id text primary key,
  user_id text not null,
  course_id text,
  kind text not null check (kind in ('lesson', 'quiz', 'flashcards', 'review', 'minigame')),
  started_at text not null,
  minutes integer not null default 0,
  meta text not null default '{}',
  -- 0006 port: the 1..120 clamp of src/lib/sessions.ts. Note the column keeps
  -- default 0 (parity with Postgres, where NOT VALID left legacy defaults
  -- alone); every app write sets minutes explicitly inside the clamp.
  constraint study_sessions_minutes_clamped check (minutes between 1 and 120)
);

create index study_sessions_course_id_idx on study_sessions (course_id);
create index study_sessions_user_started_idx on study_sessions (user_id, started_at desc);

-- ============================================================ xp_ledger (append-only)

create table xp_ledger (
  id text primary key,
  user_id text not null,
  amount integer not null,
  source text not null,
  description text,
  awarded_at text not null,
  -- 0006 port + phase 9c amendment (XP principle, approved 2026-10-31):
  -- amount is bound to XP_PER_SOURCE (src/lib/gamification.ts) — the study
  -- kinds plus the library_upload award (+10, capped at 3/day app-side).
  -- Changing one is a product change that needs a matching schema edit here.
  constraint xp_ledger_source_allowed
    check (source in ('lesson', 'flashcards', 'quiz', 'review', 'minigame', 'library_upload')),
  constraint xp_ledger_amount_matches_source
    check (
      amount = case source
        when 'lesson' then 10
        when 'flashcards' then 30
        when 'quiz' then 20
        when 'review' then 10
        when 'minigame' then 15
        when 'library_upload' then 10
      end
    )
);

create index xp_ledger_user_awarded_idx on xp_ledger (user_id, awarded_at desc);
create unique index xp_ledger_double_award_guard on xp_ledger (user_id, source, description);

-- ============================================================ tutor_conversations

create table tutor_conversations (
  id text primary key,
  user_id text not null,
  course_id text references courses (id) on delete set null,
  title text not null check (length(title) between 1 and 200),
  -- The 0005 messages-shape CHECK (tutor_messages_shape_ok) is not
  -- reproducible here (SQLite CHECK constraints cannot contain subqueries);
  -- it is enforced by the D1 provider's write path. See the header mapping.
  messages text not null default '[]',
  archived_at text,
  created_at text not null,
  updated_at text not null,
  read_only integer not null default 0 check (read_only in (0, 1))
);

create index tutor_conversations_user_updated_idx on tutor_conversations (user_id, updated_at desc);

create table material_cleanup (
  id text primary key,
  user_id text not null,
  storage_path text not null,
  completed_at text
);
create index material_cleanup_pending_idx on material_cleanup (user_id, id) where completed_at is null;

create table private_file_allocations (
  id text primary key,
  user_id text not null,
  course_id text,
  storage_path text not null check (storage_path <> '' and storage_path not like 'library/%'),
  bytes integer check (bytes is null or (typeof(bytes) = 'integer' and bytes >= 0)),
  state text not null check (state in ('reserved', 'active', 'cleanup')),
  lease_until text,
  upload_id text,
  cleanup_attempts integer not null default 0 check (cleanup_attempts >= 0),
  check ((state = 'reserved') = (lease_until is not null)),
  check (state <> 'reserved' or (bytes > 0 and bytes is not null and course_id is not null)),
  check (state <> 'active' or upload_id is null)
);
create index private_file_allocations_owner_state on private_file_allocations (user_id, state, lease_until);
create index private_file_allocations_unreconciled on private_file_allocations (user_id, id) where bytes is null;
create index private_file_allocations_cleanup on private_file_allocations (user_id, cleanup_attempts, id)
  where state = 'cleanup' and bytes is not null;

-- ============================================================ phase 9c library
--
-- Curated catalogs (schools / subjects) are seeded by hand-editable SQL
-- (cloudflare/d1/seed-catalogs.sql, insert or ignore — re-applying is safe);
-- new catalog entries are added by editing that seed at pilot scale.
-- library rows are app-data: user_id stays plain TEXT per convention. Their
-- real FKs: catalogs (no ON DELETE action — a school/subject still referenced
-- by a document cannot be deleted) and the document itself (CASCADE, with the
-- recorded caveat: NO document-delete path at pilot scale — removal flips
-- library_documents.status; a future delete feature must change the FK
-- action first or wallets inflate when spend rows cascade away).

create table schools (
  id text primary key,
  name text not null,
  short_name text
);

create unique index schools_name_uniq on schools (name);

create table subjects (
  id text primary key,
  name text not null
);

create unique index subjects_name_uniq on subjects (name);

create table library_documents (
  id text primary key,
  user_id text not null,
  school_id text not null references schools (id),
  subject_id text not null references subjects (id),
  -- Optional short course code like "MI2021" — the only free-text field
  -- besides the title; everything else comes from the curated catalogs.
  course_code text,
  title text not null,
  type text not null check (type in ('pdf', 'docx', 'txt')),
  storage_path text not null,
  -- Hash of the file bytes: the duplicate-upload gate reads it
  -- (app-level read-then-reject for a friendly message; plain index per plan).
  file_hash text not null,
  -- The one extraction performed at upload — consumed by the AI review and
  -- the TXT preview; also the groundwork for future full-text search
  -- (deliberately out of scope, plan audit finding 5). The 1,000,000 cap is
  -- the materials.raw_text precedent.
  raw_text text not null constraint library_documents_raw_text_max_len check (length(raw_text) <= 1000000),
  -- DOCX previews only: mammoth.convertToHtml at upload (images embedded as
  -- base64), capped ~2 MB in the upload action; the CHECK is belt-and-braces
  -- behind it (PDF/TXT rows keep it null).
  preview_html text constraint library_documents_preview_html_max_len check (preview_html is null or length(preview_html) <= 2000000),
  word_count integer not null,
  downloads_count integer not null default 0,
  -- 'removed' has NO writer at pilot scale: the report table is the intake
  -- and an operator flips the row by manual SQL (the same operator habit as
  -- editing the seed catalogs). Every library read filters
  -- status = 'published'. The column + CHECK ship now so removal never
  -- needs a migration.
  status text not null default 'published' check (status in ('published', 'removed')),
  created_at text not null
);

create unique index library_documents_storage_path_uniq on library_documents (storage_path);
create index library_documents_file_hash_idx on library_documents (file_hash);
create index library_documents_browse_idx on library_documents (school_id, subject_id, created_at desc);
create index library_documents_user_created_idx on library_documents (user_id, created_at desc);

-- begin library PDF previews
create table library_pdf_previews (
  document_id text primary key references library_documents (id) on delete cascade,
  page_count integer check (page_count > 0),
  next_page integer not null default 1 check (next_page > 0),
  lease_token text,
  lease_until integer not null default 0,
  retry_at integer not null default 0,
  failures integer not null default 0
);

create index library_pdf_previews_due_idx on library_pdf_previews (retry_at, document_id)
  where next_page <= 20 and (page_count is null or next_page <= page_count);

create table library_original_uploads (
  document_id text primary key,
  user_id text not null,
  storage_path text not null unique,
  state text not null check (state in ('uploading', 'stored', 'cleanup')),
  retry_at integer not null
);

create index library_original_uploads_due_idx on library_original_uploads (retry_at, document_id)
  where state in ('stored', 'cleanup');
-- end library PDF previews

create table library_downloads (
  id text primary key,
  user_id text not null,
  document_id text not null references library_documents (id) on delete cascade,
  downloaded_at text not null
);

-- Append-only: the spend side of the download-credits wallet —
-- balance = SUM(download_grants.amount) - COUNT(library_downloads).
create index library_downloads_user_downloaded_idx on library_downloads (user_id, downloaded_at);

create table download_grants (
  id text primary key,
  user_id text not null,
  kind text not null check (kind in ('level_up', 'weekly')),
  -- The grant period: the level number ('2'..'10') for level_up bundles, the
  -- local week-start date ('YYYY-MM-DD') for weekly drips. The UNIQUE key
  -- makes every lazy grant idempotent (insert-or-ignore can never
  -- double-grant). Level >= 11 grants nothing; 200 is the hard cap and the
  -- skip-not-truncate clamp rule lives in the provider (phase 9c Task 6).
  period_key text not null,
  amount integer not null constraint download_grants_amount_positive check (amount > 0),
  granted_at text not null
);

create unique index download_grants_unique_period_idx on download_grants (user_id, kind, period_key);

create table document_reports (
  id text primary key,
  document_id text not null references library_documents (id) on delete cascade,
  user_id text not null,
  created_at text not null
);

-- One report per user per document; the report table is the removal intake
-- (report-and-remove — no moderation backend at pilot scale).
create unique index document_reports_document_user_uniq on document_reports (document_id, user_id);

-- BEGIN Task 6 tutor passages
alter table materials add column tutor_index_key text;
alter table materials add column tutor_pdf_page_starts text;

create table if not exists tutor_passages (
  id integer primary key,
  material_id text not null references materials (id) on delete cascade,
  scope text not null,
  body text not null,
  terms text not null,
  page integer
);

create index if not exists tutor_passages_material_idx on tutor_passages (material_id);
create virtual table if not exists tutor_passages_fts using fts5(
  scope, terms, content='tutor_passages', content_rowid='id', tokenize='unicode61 remove_diacritics 2'
);

create trigger if not exists tutor_passages_insert after insert on tutor_passages begin
  insert into tutor_passages_fts (rowid, scope, terms) values (new.id, new.scope, new.terms);
end;

create trigger if not exists tutor_passages_delete after delete on tutor_passages begin
  insert into tutor_passages_fts (tutor_passages_fts, rowid, scope, terms) values ('delete', old.id, old.scope, old.terms);
end;

alter table materials add column tutor_text_revision integer not null default 0;
alter table materials add column tutor_pdf_page_revision integer not null default 0;


create trigger tutor_passages_invalidate
after update of raw_text, course_id, user_id on materials
when old.raw_text is not new.raw_text or old.course_id is not new.course_id or old.user_id is not new.user_id
begin
  delete from tutor_passages where material_id = new.id;
  update materials set tutor_index_key = null,
    tutor_text_revision = old.tutor_text_revision + (old.raw_text is not new.raw_text)
  where id = new.id;
end;

-- UPDATE OF records that offsets were supplied even if the JSON is identical.
-- Both triggers use OLD's text revision, so their execution order is irrelevant.
create trigger tutor_passages_record_pages
after update of tutor_pdf_page_starts on materials
when old.tutor_pdf_page_starts is not new.tutor_pdf_page_starts
  or old.tutor_pdf_page_revision <> old.tutor_text_revision + (old.raw_text is not new.raw_text)
begin
  delete from tutor_passages where material_id = new.id;
  update materials set tutor_index_key = null,
    tutor_pdf_page_revision = old.tutor_text_revision + (old.raw_text is not new.raw_text)
  where id = new.id;
end;
-- END Task 6 tutor passages
