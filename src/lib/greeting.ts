// Which greeting a time of day maps to. Kept pure so the boundary hours are
// testable without freezing the clock in a component test.

export type GreetingKey = "greetingMorning" | "greetingAfternoon" | "greetingEvening";

/** 05:00–11:59 morning, 12:00–17:59 afternoon, 18:00–04:59 evening. */
export function greetingKeyForHour(hour: number): GreetingKey {
  if (hour >= 5 && hour < 12) return "greetingMorning";
  if (hour >= 12 && hour < 18) return "greetingAfternoon";
  return "greetingEvening";
}
