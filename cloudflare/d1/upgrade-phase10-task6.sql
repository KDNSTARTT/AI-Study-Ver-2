-- BEGIN Task 6 tutor passages
alter table materials add column tutor_index_key text;
alter table materials add column tutor_pdf_page_starts text;

create table if not exists tutor_passages (
  id integer primary key,
  material_id text not null references materials (id) on delete cascade,
  scope text not null,
  body text not null,
  terms text not null,
  page integer
);

create index if not exists tutor_passages_material_idx on tutor_passages (material_id);
create virtual table if not exists tutor_passages_fts using fts5(
  scope, terms, content='tutor_passages', content_rowid='id', tokenize='unicode61 remove_diacritics 2'
);

create trigger if not exists tutor_passages_insert after insert on tutor_passages begin
  insert into tutor_passages_fts (rowid, scope, terms) values (new.id, new.scope, new.terms);
end;

create trigger if not exists tutor_passages_delete after delete on tutor_passages begin
  insert into tutor_passages_fts (tutor_passages_fts, rowid, scope, terms) values ('delete', old.id, old.scope, old.terms);
end;

create trigger if not exists tutor_passages_invalidate
after update of raw_text, course_id, user_id, tutor_pdf_page_starts on materials
when old.raw_text is not new.raw_text or old.course_id is not new.course_id
  or old.user_id is not new.user_id or old.tutor_pdf_page_starts is not new.tutor_pdf_page_starts
begin
  delete from tutor_passages where material_id = new.id;
  update materials set tutor_index_key = null,
    tutor_pdf_page_starts = case
      when old.raw_text is not new.raw_text and old.tutor_pdf_page_starts is new.tutor_pdf_page_starts then null
      else new.tutor_pdf_page_starts
    end
  where id = new.id;
end;
-- END Task 6 tutor passages
