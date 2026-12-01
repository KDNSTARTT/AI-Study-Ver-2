-- Apply after upgrade-phase10-task6.sql.
alter table materials add column tutor_text_revision integer not null default 0;
alter table materials add column tutor_pdf_page_revision integer not null default 0;

drop trigger if exists tutor_passages_invalidate;

create trigger tutor_passages_invalidate
after update of raw_text, course_id, user_id on materials
when old.raw_text is not new.raw_text or old.course_id is not new.course_id or old.user_id is not new.user_id
begin
  delete from tutor_passages where material_id = new.id;
  update materials set tutor_index_key = null,
    tutor_text_revision = old.tutor_text_revision + (old.raw_text is not new.raw_text)
  where id = new.id;
end;

-- UPDATE OF records that offsets were supplied even if the JSON is identical.
-- Both triggers use OLD's text revision, so their execution order is irrelevant.
create trigger tutor_passages_record_pages
after update of tutor_pdf_page_starts on materials
when old.tutor_pdf_page_starts is not new.tutor_pdf_page_starts
  or old.tutor_pdf_page_revision <> old.tutor_text_revision + (old.raw_text is not new.raw_text)
begin
  delete from tutor_passages where material_id = new.id;
  update materials set tutor_index_key = null,
    tutor_pdf_page_revision = old.tutor_text_revision + (old.raw_text is not new.raw_text)
  where id = new.id;
end;
