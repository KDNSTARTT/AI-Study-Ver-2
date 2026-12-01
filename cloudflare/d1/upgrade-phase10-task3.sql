-- Phase 10 Task 3. Apply once as a single transactional D1 batch.
-- Both rebuilt tables are leaves. Their historical IDs are copied verbatim.

create table quiz_attempts_new (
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

insert into quiz_attempts_new select * from quiz_attempts;
drop table quiz_attempts;
alter table quiz_attempts_new rename to quiz_attempts;

create index quiz_attempts_quiz_id_idx on quiz_attempts (quiz_id);
create index quiz_attempts_course_id_idx on quiz_attempts (course_id);
create index quiz_attempts_user_completed_idx on quiz_attempts (user_id, completed_at desc);

create table study_sessions_new (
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

insert into study_sessions_new select * from study_sessions;
drop table study_sessions;
alter table study_sessions_new rename to study_sessions;

create index study_sessions_course_id_idx on study_sessions (course_id);
create index study_sessions_user_started_idx on study_sessions (user_id, started_at desc);

alter table tutor_conversations add column read_only integer not null default 0 check (read_only in (0, 1));

create table material_cleanup (
  id text primary key,
  user_id text not null,
  storage_path text not null,
  completed_at text
);
create index material_cleanup_pending_idx on material_cleanup (user_id, id) where completed_at is null;
