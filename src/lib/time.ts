import { DateTime } from "luxon";

/** Every date the owner sees or types is in this zone. The database stores UTC. */
export const TIME_ZONE = "America/Los_Angeles";

export const inZone = (date: Date) => DateTime.fromJSDate(date, { zone: TIME_ZONE });

/** Calendar day in Los Angeles, such as "2026-12-28". Daily caps count by this. */
export const dayKey = (date: Date) => inZone(date).toFormat("yyyy-MM-dd");

/** Start and end of a Los Angeles day. 23 or 25 hours apart when the clocks change. */
export function dayBounds(date: Date) {
  const start = inZone(date).startOf("day");
  return { start: start.toJSDate(), end: start.plus({ days: 1 }).toJSDate() };
}

/** Value for <input type="datetime-local">. */
export const toInputValue = (date: Date) => inZone(date).toFormat("yyyy-MM-dd'T'HH:mm");

/** Reads a datetime-local value as Los Angeles time. Null if it is not a real time there. */
export function fromInputValue(value: string): Date | null {
  const parsed = DateTime.fromISO(value, { zone: TIME_ZONE });
  // In the skipped hour each spring, Luxon moves the time forward. Refuse rather than guess.
  if (!parsed.isValid || parsed.toFormat("yyyy-MM-dd'T'HH:mm") !== value.slice(0, 16)) return null;
  return parsed.toJSDate();
}

export const formatDateTime = (date: Date) => inZone(date).toFormat("ccc, LLL d, h:mm a");
export const formatTime = (date: Date) => inZone(date).toFormat("h:mm a");
export const formatDay = (date: Date) => inZone(date).toFormat("cccc, LLLL d");
