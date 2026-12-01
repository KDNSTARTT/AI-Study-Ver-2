-- Existing entries stay manual. Clearing a deleted target preserves its plan entry.
alter table study_plan_entries add column lesson_id text references lessons (id) on delete set null
  check (lesson_id is null or activity in ('lesson', 'flashcards'));
alter table study_plan_entries add column quiz_id text references quizzes (id) on delete set null
  check (quiz_id is null or (activity = 'quiz' and lesson_id is null));
alter table study_plan_entries add column completed_automatically integer not null default 0
  check (completed_automatically = 0 or (completed_automatically = 1 and status = 'done'));

create index study_plan_entries_lesson_link_idx on study_plan_entries (lesson_id) where lesson_id is not null;
create index study_plan_entries_quiz_link_idx on study_plan_entries (quiz_id) where quiz_id is not null;
