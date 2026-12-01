import type { D1Client, D1Statement } from "./d1-client";

export async function deleteStudyContent(client: D1Client, userId: string, target: "courses" | "materials", id: string) {
  const course = target === "courses";
  const owned = "user_id = ? and id = ?";
  const selected = `select id from ${target} where ${owned}`;
  const reference = course ? "course_id" : "id";
  const dependent = course
    ? `course_id in (${selected})`
    : `lesson_id in (select id from lessons where user_id = ? and material_id in (${selected}))`;
  const params = course ? [userId, userId, id] : [userId, userId, userId, id];
  const statements: D1Statement[] = [
    {
      sql: `insert into private_file_allocations (id, user_id, course_id, storage_path, state)
            select id, user_id, course_id, storage_path, 'active' from materials
            where user_id = ? and ${reference} in (${selected})
              and type <> 'paste' and storage_path <> '' and storage_path not like 'library/%'
            on conflict(id) do nothing`,
      params: [userId, userId, id],
    },
    {
      sql: `update private_file_allocations set state = 'cleanup', lease_until = null
            where user_id = ? and ${reference} in (${selected}) and state <> 'cleanup'`,
      params: [userId, userId, id],
    },
    {
      sql: `insert into material_cleanup (id, user_id, storage_path)
            select id, user_id, storage_path from private_file_allocations
            where user_id = ? and ${reference} in (${selected}) and state = 'cleanup'
            on conflict(id) do nothing`,
      params: [userId, userId, id],
    },
    ...(["flashcards", "quizzes"] as const).map((table) => ({
      sql: `delete from ${table} where user_id = ? and ${dependent}`,
      params,
    })),
  ];
  if (course) {
    statements.push({
      sql: `update tutor_conversations set read_only = 1, archived_at = coalesce(archived_at, ?)
            where user_id = ? and course_id in (${selected})`,
      params: [new Date().toISOString(), userId, userId, id],
    });
  }
  statements.push({ sql: `delete from ${target} where ${owned} returning id`, params: [userId, id] });
  return Boolean((await client.batch(statements)).at(-1)?.length);
}
