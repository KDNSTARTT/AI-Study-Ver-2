-- Apply before enabling the Phase 10 Task 11 preview reader and scheduler.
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

insert into library_pdf_previews (document_id)
select id from library_documents where type = 'pdf' and status = 'published';
