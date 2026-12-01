-- Phase 10 Task 5: pending password changes are owned by their auth session.
-- Run before deploying the server actions. This migration is additive.
create table if not exists password_change_requests (
  session_id text primary key not null references auth_sessions (id) on delete cascade,
  request_id text not null,
  code_hash text not null,
  current_password_hash text not null,
  new_password_hash text not null,
  attempts integer not null default 0,
  expires_at text not null
);
