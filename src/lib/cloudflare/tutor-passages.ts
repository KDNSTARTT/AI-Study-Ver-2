import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";

import type { TutorPassage } from "../types";
import { splitTutorPassages, tutorTerms, type TutorSearchQuery } from "../tutor-retrieval";
import type { D1Client, D1Statement } from "./d1-client";

type MaterialTextRow = {
  id: string;
  raw_text: string;
  tutor_pdf_page_starts: string | null;
  tutor_text_revision: number;
  tutor_pdf_page_revision: number;
};
const pageSchema = z.array(z.number().int().nonnegative());
const INSERT_GROUP_SIZE = 40;
const TOP_PASSAGES = 4;
const OWNED_UNINDEXED_TEXT = `
  select m.id, m.raw_text, m.tutor_pdf_page_starts, m.tutor_text_revision, m.tutor_pdf_page_revision
  from materials m join courses c on c.id = m.course_id and c.user_id = m.user_id
  where m.user_id = ? and m.course_id = ? and m.tutor_index_key is null
    and length(trim(m.raw_text)) > 0 and coalesce(m.storage_path, '') not like 'library/%'`;

function scopeKey(userId: string, courseId: string) {
  return createHash("sha256").update(JSON.stringify([userId, courseId])).digest("hex");
}

function physicalPages(stored: string | null, text: string): number[] | undefined {
  if (!stored) return;
  try {
    const parsed = pageSchema.safeParse(JSON.parse(stored));
    if (parsed.success && parsed.data[0] === 0 && parsed.data.every(
      (start, index, list) => start <= text.length && (index === 0 || start >= list[index - 1]),
    )) return parsed.data;
  } catch {
    // Old or malformed metadata has no usable page positions.
  }
}

async function indexTutorMaterial(
  client: D1Client, userId: string, courseId: string, row: MaterialTextRow,
) {
  const key = randomUUID();
  const scope = scopeKey(userId, courseId);
  const pages = row.tutor_text_revision === row.tutor_pdf_page_revision
    ? physicalPages(row.tutor_pdf_page_starts, row.raw_text)
    : undefined;
  const passages = splitTutorPassages(row.raw_text, pages);
  const statements: D1Statement[] = [{
    sql: `update materials set tutor_index_key = ?
          where id = ? and user_id = ? and course_id = ? and tutor_index_key is null
            and raw_text = ? and tutor_pdf_page_starts is ?
            and tutor_text_revision = ? and tutor_pdf_page_revision = ?`,
    params: [key, row.id, userId, courseId, row.raw_text, row.tutor_pdf_page_starts,
      row.tutor_text_revision, row.tutor_pdf_page_revision],
  }];
  for (let start = 0; start < passages.length; start += INSERT_GROUP_SIZE) {
    const group = passages.slice(start, start + INSERT_GROUP_SIZE).map(({ text, page }) => [
      text, tutorTerms(text).join(" "), page,
    ]);
    statements.push({
      sql: `insert into tutor_passages (material_id, scope, body, terms, page)
            select m.id, ?, json_extract(p.value, '$[0]'), json_extract(p.value, '$[1]'), json_extract(p.value, '$[2]')
            from materials m, json_each(?) p
            where m.id = ? and m.user_id = ? and m.course_id = ? and m.tutor_index_key = ?`,
      params: [scope, JSON.stringify(group), row.id, userId, courseId, key],
    });
  }
  // A competing write or backfill that won the guarded update leaves these
  // inserts empty. Errors roll back the marker so the next search can retry.
  await client.batch(statements);
}

export async function indexSavedTutorMaterial(client: D1Client, userId: string, courseId: string, id: string) {
  // UPDATE RETURNING supplies values from before the AFTER triggers.
  const [row] = await client.query<MaterialTextRow>(
    `${OWNED_UNINDEXED_TEXT} and m.id = ?`, [userId, courseId, id],
  );
  if (row) await indexTutorMaterial(client, userId, courseId, row);
}

async function backfillOwnedCourse(client: D1Client, userId: string, courseId: string) {
  let cursor: string | null = null;
  for (;;) {
    const rows: MaterialTextRow[] = await client.query<MaterialTextRow>(
      `${OWNED_UNINDEXED_TEXT} and (? is null or m.id > ?) order by m.id limit 4`,
      [userId, courseId, cursor, cursor],
    );
    await Promise.all(rows.map((row) => indexTutorMaterial(client, userId, courseId, row)));
    if (rows.length < 4) return;
    cursor = rows[rows.length - 1].id;
  }
}

export async function searchTutorPassages(
  client: D1Client, userId: string, courseId: string, query: TutorSearchQuery,
): Promise<TutorPassage[]> {
  const tokens = (list: string[]) => list.filter((term) => /^[\p{L}\p{N}]{2,48}$/u.test(term));
  const question = [...new Set(tokens(query.question))].slice(0, 16);
  const previous = [...new Set(tokens(query.previous))].filter((term) => !question.includes(term)).slice(0, 10);
  const terms = [...new Set([...question, ...previous])];
  if (!terms.length) return [];

  await backfillOwnedCourse(client, userId, courseId);
  const match = `scope:${scopeKey(userId, courseId)} AND terms:(${terms.map((term) => `"${term}"`).join(" OR ")})`;
  const weights = [...question.map((term) => [term, 3]), ...previous.map((term) => [term, 2])];
  // Rank by distinct query terms in owned candidates. FTS5's BM25 would
  // otherwise use term frequencies from the entire multi-tenant index.
  return client.query<TutorPassage>(
    `select m.id as materialId, m.name as materialName, p.body as text, p.page
     from tutor_passages_fts f join tutor_passages p on p.id = f.rowid
     join materials m on m.id = p.material_id
     join courses c on c.id = m.course_id and c.user_id = m.user_id
     where tutor_passages_fts match ? and m.user_id = ? and m.course_id = ?
       and coalesce(m.storage_path, '') not like 'library/%'
     order by (
       select sum(json_extract(value, '$[1]')) from json_each(?)
       where instr(' ' || p.terms || ' ', ' ' || json_extract(value, '$[0]') || ' ') > 0
     ) desc, p.id limit ?`,
    [match, userId, courseId, JSON.stringify(weights), TOP_PASSAGES],
  );
}
