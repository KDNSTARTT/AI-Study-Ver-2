-- AI Study — 0005_tutor_conversations.sql (Phase 7, Task 1)
-- Apply like 0003/0004: Supabase Dashboard → SQL editor → paste → Run.
--
-- Persisted tutor conversations (Phase 7). This deliberately reverses the
-- Phase 5 decision "nothing persisted" (user approved 2026-10-11): the chat
-- was client-owned and lost on reload. The 10-active-conversation cap and the
-- prune of the oldest active row are enforced app-side in the providers;
-- the DB guarantees ownership (RLS), the message shape and length ceilings.

-- Shape validator for the messages jsonb column. A CHECK constraint cannot
-- contain a subquery, so the per-turn checks live in this IMMUTABLE function.
create or replace function public.tutor_messages_shape_ok(messages jsonb)
returns boolean
language sql
immutable
as $$
  select case
    when messages is null or jsonb_typeof(messages) <> 'array' then false
    when jsonb_array_length(messages) > 400 then false
    else (
      select count(*)
      from jsonb_array_elements(messages) as turn
      where jsonb_typeof(turn) <> 'object'
        or coalesce(jsonb_typeof(turn -> 'role'), 'null') <> 'string'
        or turn ->> 'role' not in ('user', 'assistant')
        or coalesce(jsonb_typeof(turn -> 'content'), 'null') <> 'string'
        or char_length(turn ->> 'content') = 0
        or char_length(turn ->> 'content') > 8000
        or coalesce(jsonb_typeof(turn -> 'at'), 'null') <> 'string'
    ) = 0
  end
$$;

create table public.tutor_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- nullable: history survives a later course deletion (on delete set null)
  course_id uuid references public.courses (id) on delete set null,
  title text not null check (char_length(title) between 1 and 200),
  messages jsonb not null default '[]' check (tutor_messages_shape_ok(messages)),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.tutor_conversations enable row level security;

create policy "tutor_conversations_select_own" on public.tutor_conversations
  for select to authenticated using (user_id = auth.uid());
create policy "tutor_conversations_insert_own" on public.tutor_conversations
  for insert to authenticated with check (
    user_id = auth.uid()
    and (
      course_id is null
      or exists (
        select 1 from public.courses c
        where c.id = course_id and c.user_id = auth.uid()
      )
    )
  );
create policy "tutor_conversations_update_own" on public.tutor_conversations
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "tutor_conversations_delete_own" on public.tutor_conversations
  for delete to authenticated using (user_id = auth.uid());

create index tutor_conversations_user_updated_idx
  on public.tutor_conversations (user_id, updated_at desc);

grant select, insert, update, delete on public.tutor_conversations to authenticated;
