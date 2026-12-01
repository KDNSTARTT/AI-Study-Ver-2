import { randomUUID } from "node:crypto";

import { studyPlanDay } from "../study-plan";
import type { StudyPlanInput, StudyPlanTarget } from "../types";
import type { D1Client, D1Statement } from "./d1-client";

export async function savePlanEntry(client: D1Client, userId: string, input: StudyPlanInput, now: Date) {
  if (input.targetId && (!input.courseId || input.activity === "review")) return false;
  const id = input.id ?? randomUUID();
  const quizId = input.activity === "quiz" ? input.targetId : undefined;
  const lessonId = input.activity === "quiz" ? undefined : input.targetId;
  const columns = "id, user_id, course_id, date, activity, title, planned_minutes, lesson_id, quiz_id";

  const candidate = `with input (${columns}) as (values (?, ?, ?, ?, ?, ?, ?, ?, ?)),
    valid as (
      select i.* from input i
      where (i.course_id is null or exists (select 1 from courses c where c.id = i.course_id and c.user_id = i.user_id))
        and (i.lesson_id is null or exists (
          select 1 from lessons l where l.id = i.lesson_id and l.course_id = i.course_id and l.user_id = i.user_id
        ))
        and (i.quiz_id is null or exists (
          select 1 from quizzes q where q.id = i.quiz_id and q.course_id = i.course_id and q.user_id = i.user_id
        ))
        and (i.activity <> 'flashcards' or i.lesson_id is null or exists (
          select 1 from flashcards f where f.lesson_id = i.lesson_id and f.course_id = i.course_id and f.user_id = i.user_id
        ))
    )`;
  const params = [
    id, userId, input.courseId ?? null, input.date, input.activity, input.title,
    input.plannedMinutes, lessonId ?? null, quizId ?? null,
  ];
  const [row] = input.id
    ? await client.query(
        `${candidate}
         update study_plan_entries
         set (course_id, date, activity, title, planned_minutes, lesson_id, quiz_id) =
           (select course_id, date, activity, title, planned_minutes, lesson_id, quiz_id from valid),
           status = case when date <> (select date from valid) then 'planned' else status end
         where id = ? and user_id = ? and status <> 'done' and exists (select 1 from valid)
         returning id`,
        [...params, id, userId],
      )
    : await client.query(
        `${candidate}
         insert into study_plan_entries (${columns}, created_at)
         select ${columns}, ? from valid returning id`,
        [...params, now.toISOString()],
      );
  return Boolean(row);
}

export function completePlanEntry(
  userId: string,
  courseId: string,
  activity: StudyPlanTarget["activity"],
  targetId: string,
  now: Date,
  evidence: D1Statement,
): D1Statement {
  const link = activity === "quiz" ? "quiz_id" : "lesson_id";
  return {
    sql: `update study_plan_entries set status = 'done', completed_automatically = 1
          where user_id = ? and id = (
            select id from study_plan_entries
            where user_id = ? and course_id = ? and activity = ? and ${link} = ?
              and status in ('planned', 'missed') and date <= ?
            order by date desc, id limit 1
          ) and (${evidence.sql}) returning id`,
    params: [userId, userId, courseId, activity, targetId, studyPlanDay(now), ...evidence.params],
  };
}
