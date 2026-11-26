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
      sql: `insert into material_cleanup (id, user_id, storage_path)
            select id, user_id, storage_path from materials
            where user_id = ? and ${reference} in (${selected})
              and storage_path <> '' and storage_path not like 'library/%'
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

export async function cleanMaterialFiles(client: D1Client, userId: string, deleteFile: (path: string) => Promise<void>) {
  const pending = await client.query<{ id: string; storage_path: string }>(
    "select id, storage_path from material_cleanup where user_id = ? and completed_at is null order by id limit 20",
    [userId],
  );
  for (const { id, storage_path } of pending) {
    try {
      await deleteFile(storage_path);
      await client.query(
        "update material_cleanup set completed_at = ? where user_id = ? and id = ? and completed_at is null",
        [new Date().toISOString(), userId, id],
      );
    } catch (error) {
      console.error("Private material cleanup failed; queued for retry", error instanceof Error ? error.name : "");
    }
  }
  return !(await hasPendingMaterialFiles(client, userId));
}

export async function hasPendingMaterialFiles(client: D1Client, userId: string) {
  const rows = await client.query(
    "select 1 from material_cleanup where user_id = ? and completed_at is null limit 1",
    [userId],
  );
  return rows.length > 0;
}
