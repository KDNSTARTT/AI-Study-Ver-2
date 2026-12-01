-- Drain the old private upload writers before applying this migration.
-- NULL bytes are deliberately unresolved until an authenticated HEAD succeeds.
create table if not exists private_file_allocations (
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
create index if not exists private_file_allocations_owner_state on private_file_allocations (user_id, state, lease_until);
create index if not exists private_file_allocations_unreconciled on private_file_allocations (user_id, id) where bytes is null;
create index if not exists private_file_allocations_cleanup on private_file_allocations (user_id, cleanup_attempts, id)
  where state = 'cleanup' and bytes is not null;

insert into private_file_allocations (id, user_id, course_id, storage_path, state)
select id, user_id, course_id, storage_path, 'active' from materials
where type <> 'paste' and storage_path <> '' and storage_path not like 'library/%'
on conflict(id) do nothing;

insert into private_file_allocations (id, user_id, storage_path, state)
select id, user_id, storage_path, 'cleanup' from material_cleanup
where completed_at is null and storage_path <> '' and storage_path not like 'library/%'
on conflict(id) do nothing;
