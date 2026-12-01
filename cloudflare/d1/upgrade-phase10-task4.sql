-- Existing quiz contents and recorded attempts keep their IDs and data.
alter table quizzes add column version integer not null default 0;
