import { Prisma, type PublishAttempt } from "@/generated/prisma/client";
import { audit } from "./audit";
import { db } from "./db";
import { AppError } from "./errors";
import { getAdapter, type AdapterFactory } from "./platforms";
import { PublishError, type PublishAccount, type PublishRequest } from "./platforms/types";
import { postInclude } from "./posts";
import { findConflict, lockSchedule, OUTCOME_UNKNOWN } from "./scheduling";

/** Posts later than this are not published, so a restarted worker cannot release a backlog. */
export const LATE_LIMIT_MINUTES = 60;
/** A publish with no heartbeat for this long means its worker has stopped. */
export const STALE_MINUTES = 5;
const HEARTBEAT_MS = 15_000;
const PUBLISH_TIMEOUT_MS = 20 * 60_000;
/** A slow video on one account should not hold up the others. */
const PUBLISH_AT_ONCE = 4;
const MINUTE = 60_000;

/** Attempts running in this process. A sleeping laptop looks like a crash, but these are still ours. */
const running = new Set<string>();

interface Claim {
  attempt: PublishAttempt;
  postId: string;
  request: PublishRequest;
  account: PublishAccount | null;
  /** Set when the post must not go out, with the reason to record. */
  refusal: { code: string; message: string } | null;
}

/** Publishes everything that is due, a few at a time. Safe to run from several workers at once. */
export async function publishDue(adapters: AdapterFactory = getAdapter) {
  const due = await db.postTarget.findMany({
    where: { status: "SCHEDULED", scheduledAt: { lte: new Date() }, post: { archivedAt: null } },
    orderBy: { scheduledAt: "asc" },
    select: { id: true },
    take: 50,
  });
  let handled = 0;
  const publishing = new Set<Promise<void>>();
  // One bad post must not hold up the rest.
  const report = (id: string, error: unknown) => console.error(`Could not handle post target ${id}`, error);
  for (const { id } of due) {
    if (publishing.size >= PUBLISH_AT_ONCE) await Promise.race(publishing);
    try {
      // Claims stay in order. Each one sees the posts already taken for its account.
      const claim = await claimTarget(id, adapters);
      if (!claim) continue;
      handled++;
      const work: Promise<void> = publishClaim(id, claim, adapters)
        .catch((error) => report(id, error))
        .finally(() => publishing.delete(work));
      publishing.add(work);
    } catch (error) {
      report(id, error);
    }
  }
  await Promise.all(publishing);
  return handled;
}

/**
 * Takes ownership of one due post: SCHEDULED -> PUBLISHING plus a STARTED attempt, in one
 * transaction. Returns null if another worker has it, or if it should wait for its gap.
 */
export async function claimTarget(targetId: string, adapters: AdapterFactory = getAdapter): Promise<Claim | null> {
  return db.$transaction(async (tx) => {
    const found = await tx.postTarget.findUnique({
      where: { id: targetId },
      select: { platform: true, post: { select: { brandId: true } } },
    });
    if (!found) return null;
    await lockSchedule(tx, found.post.brandId, found.platform);
    const locked = await tx.$queryRaw<unknown[]>`
      SELECT t.id FROM "PostTarget" t JOIN "Post" p ON p.id = t."postId"
      WHERE t.id = ${targetId} AND t.status = 'SCHEDULED' AND t."scheduledAt" <= now()
        AND t."approvedAt" IS NOT NULL AND p."archivedAt" IS NULL
      FOR UPDATE OF t SKIP LOCKED`;
    if (locked.length === 0) return null;

    const target = await tx.postTarget.findUniqueOrThrow({
      where: { id: targetId },
      include: { post: { include: postInclude } },
    });
    const { post } = target;
    const now = new Date();
    const request: PublishRequest = {
      title: post.title,
      caption: target.caption,
      media: post.media.map(({ media: m }) => ({
        id: m.id,
        kind: m.kind,
        mimeType: m.mimeType,
        bytes: m.bytes,
        width: m.width,
        height: m.height,
        durationMs: m.durationMs,
        videoCodec: m.videoCodec,
        audioCodec: m.audioCodec,
        fps: m.fps,
        storageDriver: m.storageDriver,
        storageKey: m.storageKey,
      })),
    };
    const adapter = adapters(target.platform);
    const limits = post.brand.platforms.find((p) => p.platform === target.platform);

    let refusal: Claim["refusal"] = null;
    const errors = adapter.validate(request).filter((issue) => issue.level === "error");
    if (!limits?.enabled) {
      refusal = { code: "PLATFORM_OFF", message: "This platform was turned off for the brand." };
    } else if (target.approvedInPractice !== adapter.isPractice) {
      refusal = {
        code: "MODE_CHANGED",
        message: adapter.isPractice
          ? "You approved this for real publishing, and the app is now in practice mode."
          : "You approved this in practice mode, so it was not sent for real. Retry it if you want it published.",
      };
    } else if (now.getTime() - target.scheduledAt!.getTime() > LATE_LIMIT_MINUTES * MINUTE) {
      refusal = {
        code: "MISSED_SLOT",
        message: `The worker was not running at the scheduled time. Posts more than ${LATE_LIMIT_MINUTES} minutes late are not sent.`,
      };
    } else if (errors.length > 0) {
      refusal = { code: "NOT_READY", message: errors.map((e) => e.message).join(" ") };
    } else if (!target.limitOverride) {
      const conflict = await findConflict(tx, limits, now, { exceptTargetId: targetId, sentOnly: true });
      // A gap clears by itself, so wait for it. The late limit still applies.
      if (conflict?.type === "MIN_GAP") return null;
      if (conflict) refusal = { code: conflict.type, message: conflict.message };
    }

    const number = (await tx.publishAttempt.count({ where: { targetId } })) + 1;
    const attempt = await tx.publishAttempt.create({
      data: {
        targetId,
        number,
        isPractice: adapter.isPractice,
        request: request as unknown as Prisma.InputJsonObject,
      },
    });
    await tx.postTarget.update({
      where: { id: targetId },
      data: { status: "PUBLISHING", currentAttemptId: attempt.id, heartbeatAt: now },
    });
    const account: PublishAccount | null =
      limits?.bufferChannelId && limits.bufferOrganizationId
        ? {
            channelId: limits.bufferChannelId,
            organizationId: limits.bufferOrganizationId,
            youtubeCategoryId: limits.youtubeCategoryId,
            tiktokPromotional: limits.tiktokPromotional,
          }
        : null;
    return { attempt, postId: post.id, request, account, refusal };
  });
}

async function publishClaim(targetId: string, claim: Claim, adapters: AdapterFactory) {
  const { attempt, postId, request, account, refusal } = claim;
  if (refusal) {
    return finish(targetId, postId, attempt.id, { outcome: "FAILED", errorCode: refusal.code, errorMessage: refusal.message });
  }

  running.add(attempt.id);
  const heartbeat = setInterval(() => {
    db.postTarget
      .updateMany({ where: { id: targetId, currentAttemptId: attempt.id }, data: { heartbeatAt: new Date() } })
      .catch((error) => console.error("Heartbeat failed", error));
  }, HEARTBEAT_MS);

  try {
    let result: Finish;
    try {
      const target = await db.postTarget.findUniqueOrThrow({
        where: { id: targetId },
        select: { platform: true },
      });
      const signal = AbortSignal.timeout(PUBLISH_TIMEOUT_MS);
      const published = await Promise.race([
        adapters(target.platform).publish(request, {
          account,
          idempotencyKey: attempt.id,
          attemptNumber: attempt.number,
          signal,
          onAccepted: async (externalId) => {
            await db.publishAttempt.update({ where: { id: attempt.id }, data: { externalId } });
          },
        }),
        // An adapter that ignores the signal must not hang the worker.
        new Promise<never>((_, reject) =>
          signal.addEventListener("abort", () => reject(new Error("The platform took too long to answer."))),
        ),
      ]);
      result = { outcome: "SUCCEEDED", ...published };
    } catch (error) {
      result =
        error instanceof PublishError
          ? { outcome: "FAILED", errorCode: error.code, errorMessage: error.message, response: error.payload }
          : { outcome: "UNKNOWN", errorCode: OUTCOME_UNKNOWN, errorMessage: unclear(error) };
    }
    await finish(targetId, postId, attempt.id, result);
  } finally {
    clearInterval(heartbeat);
    running.delete(attempt.id);
  }
}

const unclear = (error: unknown) =>
  `The platform gave no clear answer, so this post may or may not be live. ${error instanceof Error ? error.message : ""}`.trim();

type Finish =
  | { outcome: "SUCCEEDED"; externalId: string; externalUrl: string | null; response: unknown }
  | { outcome: "FAILED" | "UNKNOWN"; errorCode: string; errorMessage: string; response?: unknown };

async function finish(targetId: string, postId: string, attemptId: string, result: Finish) {
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "PostTarget" WHERE id = ${targetId} FOR UPDATE`;
    const target = await tx.postTarget.findUniqueOrThrow({ where: { id: targetId } });
    const { response, ...fields } = result;
    const now = new Date();
    await tx.publishAttempt.update({
      where: { id: attemptId },
      data: {
        ...fields,
        // Clears an earlier "unclear" result if the answer arrived late.
        errorCode: result.outcome === "SUCCEEDED" ? null : result.errorCode,
        errorMessage: result.outcome === "SUCCEEDED" ? null : result.errorMessage,
        response: response === undefined ? undefined : (JSON.parse(JSON.stringify(response)) as Prisma.InputJsonValue),
        finishedAt: now,
      },
    });
    await audit(tx, {
      actor: "WORKER",
      action: `target.publish_${result.outcome.toLowerCase()}`,
      postId,
      targetId,
      detail: { attemptId, ...(result.outcome === "SUCCEEDED" ? { url: result.externalUrl } : { code: result.errorCode }) },
    });

    // Another process may have given up on this attempt already. Only a success still matters then.
    if (target.currentAttemptId !== attemptId) return;
    if (result.outcome === "SUCCEEDED") {
      if (target.status === "SCHEDULED") {
        await tx.postTarget.update({ where: { id: targetId }, data: { status: "PUBLISHING" } });
      } else if (target.status !== "PUBLISHING" && target.status !== "FAILED") {
        return;
      }
      await tx.postTarget.update({
        where: { id: targetId },
        data: {
          status: "PUBLISHED",
          publishedAt: now,
          externalUrl: result.externalUrl,
          errorCode: null,
          errorMessage: null,
          heartbeatAt: null,
        },
      });
    } else if (target.status === "PUBLISHING" || (target.status === "FAILED" && target.errorCode === OUTCOME_UNKNOWN)) {
      await tx.postTarget.update({
        where: { id: targetId },
        data: {
          status: "FAILED",
          errorCode: result.errorCode,
          errorMessage: result.errorMessage,
          heartbeatAt: null,
        },
      });
    }
  });
}

/**
 * Asks the service again about a post with an unclear result. Only reads, so it can never post twice.
 * Returns false if the answer is still not known.
 */
export async function checkUnclear(targetId: string, adapters: AdapterFactory = getAdapter) {
  const target = await db.postTarget.findUnique({ where: { id: targetId } });
  const attempt = target?.currentAttemptId
    ? await db.publishAttempt.findUnique({ where: { id: target.currentAttemptId } })
    : null;
  if (!target || target.status !== "FAILED" || target.errorCode !== OUTCOME_UNKNOWN || !attempt?.externalId) {
    throw new AppError("There is nothing to check on this post.");
  }
  let result: Finish;
  try {
    const found = await adapters(target.platform).lookup(attempt.externalId, AbortSignal.timeout(30_000));
    if (!found) return false;
    result = { outcome: "SUCCEEDED", ...found };
  } catch (error) {
    if (!(error instanceof PublishError)) {
      throw new AppError(`Could not check right now. ${error instanceof Error ? error.message : ""}`.trim());
    }
    result = { outcome: "FAILED", errorCode: error.code, errorMessage: error.message, response: error.payload };
  }
  await finish(targetId, target.postId, attempt.id, result);
  return true;
}

/** Stops posts whose worker died mid-publish. They are never retried automatically. */
export async function recoverStale() {
  const stale = await db.postTarget.findMany({
    where: { status: "PUBLISHING", heartbeatAt: { lt: new Date(Date.now() - STALE_MINUTES * MINUTE) } },
    select: { id: true, postId: true, currentAttemptId: true },
  });
  for (const target of stale) {
    if (!target.currentAttemptId || running.has(target.currentAttemptId)) continue;
    await finish(target.id, target.postId, target.currentAttemptId, {
      outcome: "UNKNOWN",
      errorCode: OUTCOME_UNKNOWN,
      errorMessage: unclear(new Error("The worker stopped while publishing.")),
    });
  }
}
