"use client";

import { useEffect, useRef, useState } from "react";

import { recordStudySessionAction } from "@/lib/actions/sessions";
import { LESSON_READ_MIN_MS } from "@/lib/sessions";

/**
 * The lesson-read event: once the lesson view has stayed open long enough to
 * count as a read, records one kind "lesson" study session (which awards its
 * XP once). Renders nothing.
 */
export default function LessonReadTracker({ courseId, lessonId }: { courseId: string; lessonId: string }) {
  const recordedRef = useRef(false);
  const [startedAt] = useState(() => Date.now());

  useEffect(() => {
    const timer = setTimeout(() => {
      if (recordedRef.current) return;
      recordedRef.current = true;
      void recordStudySessionAction("lesson", Date.now() - startedAt, courseId, lessonId).catch(() => {});
    }, LESSON_READ_MIN_MS);
    return () => clearTimeout(timer);
  }, [courseId, lessonId, startedAt]);

  return null;
}
