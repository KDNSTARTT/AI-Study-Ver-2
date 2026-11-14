-- AI Study — phase 9 Task 7 live-database upgrade (xp_ledger source widening)
-- The phase 9c XP amendment adds the `library_upload` award source (+10, capped
-- at 3/day app-side). SQLite cannot ALTER a CHECK, so the extension is a table
-- rebuild: copy the rows into a new table carrying the extended CHECKs, drop
-- the old table, rename. The two indexes are recreated by hand (a rebuild
-- drops them). xp_ledger is a leaf table: no foreign keys point at it, so the
-- rename cannot break references.
-- cloudflare/d1/schema.sql stays the canonical full schema for fresh applies;
-- the table definition below is byte-identical to it.
-- Apply with:
--   env -u CF_API_TOKEN npx wrangler d1 execute <database> --remote --file cloudflare/d1/upgrade-phase9-task7.sql

create table xp_ledger_new (
  id text primary key,
  user_id text not null,
  amount integer not null,
  source text not null,
  description text,
  awarded_at text not null,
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

insert into xp_ledger_new (id, user_id, amount, source, description, awarded_at)
  select id, user_id, amount, source, description, awarded_at from xp_ledger;

drop table xp_ledger;
alter table xp_ledger_new rename to xp_ledger;

create index xp_ledger_user_awarded_idx on xp_ledger (user_id, awarded_at desc);
create unique index xp_ledger_double_award_guard on xp_ledger (user_id, source, description);
