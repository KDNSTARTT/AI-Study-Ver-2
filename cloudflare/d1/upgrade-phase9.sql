-- AI Study — phase 9 live-database upgrade (phase 9 Task 2, 2026-10-31)
-- The incremental statements applied ONCE to the live pre-phase-9 database
-- (the phase 8 database already has the 16 phase-8 tables with data).
-- cloudflare/d1/schema.sql stays the canonical full schema for fresh
-- applies; this file exists so the live transition is reviewable and
-- reproducible. The CREATE statements below are byte-identical to their
-- schema.sql counterparts (create if not exists makes the table part
-- re-runnable; the ALTER is not — it runs once).
-- Apply with:
--   env -u CF_API_TOKEN npx wrangler d1 execute <database> --remote --file cloudflare/d1/upgrade-phase9.sql

-- phase 9a: sign-up email verification (Google-created users start at 1).
alter table users add column email_verified integer not null default 0;

-- phase 9a auth: the auth_sessions class (FK to users, ON DELETE CASCADE —
-- a token/code/identity row never outlives its account).

create table if not exists password_resets (
  id text primary key,
  user_id text not null references users (id) on delete cascade,
  token_hash text not null,
  created_at text not null,
  expires_at text not null
);

create unique index if not exists password_resets_token_hash_uniq on password_resets (token_hash);
create index if not exists password_resets_expires_idx on password_resets (expires_at);

create table if not exists email_otp (
  id text primary key,
  user_id text not null references users (id) on delete cascade,
  code_hash text not null,
  attempts integer not null default 0,
  created_at text not null,
  expires_at text not null
);

create unique index if not exists email_otp_user_id_uniq on email_otp (user_id);
create index if not exists email_otp_expires_idx on email_otp (expires_at);

create table if not exists auth_identities (
  id text primary key,
  user_id text not null references users (id) on delete cascade,
  provider text not null,
  provider_sub text not null,
  created_at text not null
);

create unique index if not exists auth_identities_provider_sub_uniq on auth_identities (provider, provider_sub);
create index if not exists auth_identities_user_id_idx on auth_identities (user_id);

-- phase 9c library: catalogs + documents + the credits-wallet rows.

create table if not exists schools (
  id text primary key,
  name text not null,
  short_name text
);

create unique index if not exists schools_name_uniq on schools (name);

create table if not exists subjects (
  id text primary key,
  name text not null
);

create unique index if not exists subjects_name_uniq on subjects (name);

create table if not exists library_documents (
  id text primary key,
  user_id text not null,
  school_id text not null references schools (id),
  subject_id text not null references subjects (id),
  course_code text,
  title text not null,
  type text not null check (type in ('pdf', 'docx', 'txt')),
  storage_path text not null,
  file_hash text not null,
  raw_text text not null constraint library_documents_raw_text_max_len check (length(raw_text) <= 1000000),
  preview_html text constraint library_documents_preview_html_max_len check (preview_html is null or length(preview_html) <= 2000000),
  word_count integer not null,
  downloads_count integer not null default 0,
  status text not null default 'published' check (status in ('published', 'removed')),
  created_at text not null
);

create unique index if not exists library_documents_storage_path_uniq on library_documents (storage_path);
create index if not exists library_documents_file_hash_idx on library_documents (file_hash);
create index if not exists library_documents_browse_idx on library_documents (school_id, subject_id, created_at desc);
create index if not exists library_documents_user_created_idx on library_documents (user_id, created_at desc);

create table if not exists library_downloads (
  id text primary key,
  user_id text not null,
  document_id text not null references library_documents (id) on delete cascade,
  downloaded_at text not null
);

create index if not exists library_downloads_user_downloaded_idx on library_downloads (user_id, downloaded_at);

create table if not exists download_grants (
  id text primary key,
  user_id text not null,
  kind text not null check (kind in ('level_up', 'weekly')),
  period_key text not null,
  amount integer not null constraint download_grants_amount_positive check (amount > 0),
  granted_at text not null
);

create unique index if not exists download_grants_unique_period_idx on download_grants (user_id, kind, period_key);

create table if not exists document_reports (
  id text primary key,
  document_id text not null references library_documents (id) on delete cascade,
  user_id text not null,
  created_at text not null
);

create unique index if not exists document_reports_document_user_uniq on document_reports (document_id, user_id);
