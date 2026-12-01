-- Run before deploying Phase 10 Task 2. The existing profile/auth schema
-- does not store user timezones. Date-only exams use Asia/Ho_Chi_Minh.
create table if not exists course_milestones (
  id text primary key,
  user_id text not null,
  course_id text not null references courses (id) on delete cascade,
  name text check (name is null or length(trim(name)) between 1 and 120),
  due_at text not null,
  calendar_day text
);
create index if not exists course_milestones_owner_course_due on course_milestones (user_id, course_id, due_at);

-- Old <input type="date"> values went through Date#toISOString(),
-- which produced YYYY-MM-DDT00:00:00.000Z. Other timestamp formats
-- (including midnight with an explicit local offset) carry a real instant.
-- A manually imported real UTC-midnight exam can have the same serialized
-- value. List independently confirmed timed course IDs in timed_overrides.
with timed_overrides(course_id) as (
  values (null) -- confirmed timed course IDs
),
legacy as (
  select c.id, c.user_id, c.exam_date,
    case when length(exam_date) = 10
      or (substr(exam_date, 11) = 'T00:00:00.000Z' and t.course_id is null)
    then substr(exam_date, 1, 10) end as calendar_day
  from courses c
  left join (select distinct course_id from timed_overrides) t on t.course_id = c.id
  where exam_date <> ''
)
insert into course_milestones (id, user_id, course_id, name, due_at, calendar_day)
select 'legacy-exam:' || id, user_id, id, null,
  case when calendar_day is not null
    then strftime('%Y-%m-%dT%H:%M:%fZ', calendar_day, '+17 hours')
    else strftime('%Y-%m-%dT%H:%M:%fZ', exam_date) end,
  calendar_day
from legacy
where julianday(exam_date) is not null
on conflict(id) do nothing;

-- Mark the rows successfully transferred. Re-running this file after a user
-- edits or deletes the migrated milestone will leave that change intact.
update courses set exam_date = ''
where exam_date <> '' and exists (
  select 1 from course_milestones m
  where m.id = 'legacy-exam:' || courses.id and m.user_id = courses.user_id
);
