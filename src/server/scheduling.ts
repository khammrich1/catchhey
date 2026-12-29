import { DateTime } from "luxon";
import type { BrandPlatform, Platform } from "@/generated/prisma/client";
import { PLATFORM_NAMES } from "@/lib/platforms";
import { dayKey, formatDay, formatTime, TIME_ZONE } from "@/lib/time";
import type { Tx } from "./db";
import { isPracticeMode } from "./platforms";

export const OUTCOME_UNKNOWN = "OUTCOME_UNKNOWN";

export interface SlotConflict {
  platform: Platform;
  type: "DAILY_CAP" | "MIN_GAP";
  message: string;
  /** Next time that fits every limit. Null if the next 60 days are full. */
  nextOpen: string | null;
}

type Limits = Pick<BrandPlatform, "brandId" | "platform" | "dailyCap" | "minGapMinutes">;

const MINUTE = 60_000;
const DAY = 86_400_000;
const HORIZON_DAYS = 60;

/** Makes schedule changes for one brand and platform take turns, so two cannot fill the same slot. */
export async function lockSchedule(tx: Tx, brandId: string, platform: Platform) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${brandId}:${platform}`}, 0))`;
}

interface Options {
  exceptTargetId?: string;
  /** Ignore posts still waiting on the schedule. Used at publish time, when only sent posts count. */
  sentOnly?: boolean;
}

/**
 * Times already used on this account. A post with an unclear result counts, since it may be live.
 * Practice posts do not use up real slots.
 */
async function usedTimes(tx: Tx, limits: Limits, from: Date, to: Date, { exceptTargetId, sentOnly }: Options) {
  const window = { gte: from, lt: to };
  const targets = await tx.postTarget.findMany({
    where: {
      id: { not: exceptTargetId },
      platform: limits.platform,
      approvedInPractice: isPracticeMode(),
      post: { brandId: limits.brandId },
      OR: [
        { status: { in: sentOnly ? ["PUBLISHING"] : ["SCHEDULED", "PUBLISHING"] }, scheduledAt: window },
        { status: "FAILED", errorCode: OUTCOME_UNKNOWN, scheduledAt: window },
        { status: "PUBLISHED", publishedAt: window },
      ],
    },
    select: { status: true, scheduledAt: true, publishedAt: true },
  });
  return targets.map((t) => (t.status === "PUBLISHED" ? t.publishedAt! : t.scheduledAt!));
}

function firstProblem(limits: Limits, at: Date, used: Date[]) {
  const sameDay = used.filter((time) => dayKey(time) === dayKey(at));
  if (sameDay.length >= limits.dailyCap) return { type: "DAILY_CAP" as const, count: sameDay.length };
  const gap = limits.minGapMinutes * MINUTE;
  const near = used
    .filter((time) => Math.abs(time.getTime() - at.getTime()) < gap)
    .sort((a, b) => b.getTime() - a.getTime())[0];
  return near ? { type: "MIN_GAP" as const, near } : null;
}

/** Checks one slot against the daily cap and minimum gap. Null means it fits. */
export async function findConflict(
  tx: Tx,
  limits: Limits,
  at: Date,
  options: Options = {},
): Promise<SlotConflict | null> {
  const from = new Date(at.getTime() - 2 * DAY);
  const to = new Date(at.getTime() + (HORIZON_DAYS + 2) * DAY);
  const used = await usedTimes(tx, limits, from, to, options);
  const problem = firstProblem(limits, at, used);
  if (!problem) return null;

  const name = PLATFORM_NAMES[limits.platform];
  const message =
    problem.type === "DAILY_CAP"
      ? `${name} already has ${problem.count} of ${limits.dailyCap} posts on ${formatDay(at)}.`
      : `${name} posts need ${limits.minGapMinutes} minutes between them, and one is at ${formatTime(problem.near)}.`;
  return {
    platform: limits.platform,
    type: problem.type,
    message,
    nextOpen: nextOpen(limits, at, used)?.toISOString() ?? null,
  };
}

function nextOpen(limits: Limits, wanted: Date, used: Date[]) {
  const last = wanted.getTime() + HORIZON_DAYS * DAY;
  let at = wanted;
  while (at.getTime() <= last) {
    const problem = firstProblem(limits, at, used);
    if (!problem) return at;
    if (problem.type === "MIN_GAP") {
      at = new Date(problem.near.getTime() + limits.minGapMinutes * MINUTE);
    } else {
      // Next day at the time of day first asked for, in Los Angeles time.
      const clock = DateTime.fromJSDate(wanted, { zone: TIME_ZONE });
      at = DateTime.fromJSDate(at, { zone: TIME_ZONE })
        .plus({ days: 1 })
        .set({ hour: clock.hour, minute: clock.minute, second: 0, millisecond: 0 })
        .toJSDate();
    }
  }
  return null;
}
