"use client";

import { useCallback, useRef, useState } from "react";

import { recordStudySessionAction } from "@/lib/actions/sessions";

/**
 * One finished game round records one "minigame" study session (which awards
 * its XP once through the shared award path). `record` is ref-guarded;
 * `reset` re-arms it for the next round after "play again".
 */
export function useRoundSession(): { record: () => void; reset: () => void } {
  const recordedRef = useRef(false);
  const [startedAt] = useState(() => Date.now());

  const record = useCallback(() => {
    if (recordedRef.current) return;
    recordedRef.current = true;
    void recordStudySessionAction("minigame", Date.now() - startedAt).catch(() => {});
  }, [startedAt]);

  const reset = useCallback(() => {
    recordedRef.current = false;
  }, []);

  return { record, reset };
}
