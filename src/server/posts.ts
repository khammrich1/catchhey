import { z } from "zod";
import { Prisma, type Actor, type Platform } from "@/generated/prisma/client";
import { withBrandDefaults } from "@/lib/caption";
import { PLATFORM_NAMES, PLATFORMS } from "@/lib/platforms";
import { checkMediaSet, checkPost, MAX_IMAGES } from "@/lib/rules";
import { formatDateTime } from "@/lib/time";
import { audit } from "./audit";
import { db, type Tx } from "./db";
import { AppError, notFound } from "./errors";
import { isPracticeMode } from "./platforms";
import { findConflict, lockSchedule, OUTCOME_UNKNOWN, type SlotConflict } from "./scheduling";

export const postInclude = {
  brand: { include: { platforms: true } },
  media: { include: { media: true }, orderBy: { position: "asc" } },
  targets: { orderBy: { platform: "asc" } },
} satisfies Prisma.PostInclude;

export type FullPost = Prisma.PostGetPayload<{ include: typeof postInclude }>;
type Target = FullPost["targets"][number];

export const contentSchema = z.strictObject({
  title: z.string().trim().max(200).default(""),
  notes: z.string().trim().max(2000).default(""),
  mediaIds: z.array(z.string()).max(MAX_IMAGES).default([]),
  proposedAt: z.date().nullable().default(null),
  targets: z
    .array(z.strictObject({ platform: z.enum(PLATFORMS), caption: z.string().max(10_000) }))
    .min(1, "Choose at least one platform.")
    .refine((t) => new Set(t.map((x) => x.platform)).size === t.length, "Each platform can appear once."),
});
export type PostContent = z.input<typeof contentSchema>;

/**
 * What to do when a slot breaks a daily cap or minimum gap:
 * "warn" changes nothing and reports it, "next" moves to the next open slot, "override" goes ahead.
 */
export type OnConflict = "warn" | "next" | "override";

// --- Drafts ---

export async function createDraft(
  brandId: string,
  input: PostContent,
  source: { actor: Actor; apiKeyId?: string; idempotencyKey?: string; addBrandDefaults?: boolean },
) {
  const content = contentSchema.parse(input);
  const brand = await db.brand.findUnique({ where: { id: brandId }, include: { platforms: true } });
  if (!brand) throw notFound("That brand");
  for (const { platform } of content.targets) requirePlatform(brand, platform);

  return db.$transaction(async (tx) => {
    await checkMedia(tx, content.mediaIds);
    const post = await tx.post.create({
      data: {
        brandId,
        title: content.title,
        notes: content.notes,
        proposedAt: content.proposedAt,
        createdBy: source.actor,
        apiKeyId: source.apiKeyId,
        idempotencyKey: source.idempotencyKey,
        media: { create: content.mediaIds.map((mediaId, position) => ({ mediaId, position })) },
        targets: {
          create: content.targets.map(({ platform, caption }) => ({
            platform,
            caption: source.addBrandDefaults
              ? withBrandDefaults(caption, requirePlatform(brand, platform))
              : caption.trim(),
          })),
        },
      },
      include: postInclude,
    });
    await audit(tx, { actor: source.actor, action: "post.created", postId: post.id });
    return post;
  });
}

/** Saves edits. Anything already approved whose content changed goes back to DRAFT. */
export async function updatePost(postId: string, input: PostContent) {
  const content = contentSchema.parse(input);
  return db.$transaction(async (tx) => {
    const post = await lockPost(tx, postId);
    if (post.archivedAt) throw new AppError("Restore this post before editing it.");
    await checkMedia(tx, content.mediaIds);

    const sharedChanged =
      content.title !== post.title ||
      content.mediaIds.join() !== post.media.map((m) => m.mediaId).join();
    if (sharedChanged && post.targets.some(isSent)) {
      throw new AppError("Part of this post has already published, so its title and media can't change. Make a new post.");
    }

    for (const { platform, caption } of content.targets) {
      const target = post.targets.find((t) => t.platform === platform);
      if (!target) {
        requirePlatform(post.brand, platform);
        await tx.postTarget.create({ data: { postId, platform, caption: caption.trim() } });
        continue;
      }
      const captionChanged = caption.trim() !== target.caption;
      if (!captionChanged && !sharedChanged) continue;
      if (isSent(target)) throw new AppError(`${PLATFORM_NAMES[platform]} has already published, so its caption can't change.`);
      if (target.errorCode === OUTCOME_UNKNOWN) throw unresolved(target);
      await tx.postTarget.update({
        where: { id: target.id },
        data: { caption: caption.trim(), ...(target.status === "DRAFT" ? {} : backToDraft) },
      });
    }

    for (const target of post.targets) {
      if (content.targets.some((t) => t.platform === target.platform)) continue;
      if (isSent(target) || (await tx.publishAttempt.count({ where: { targetId: target.id } })) > 0) {
        throw new AppError(`${PLATFORM_NAMES[target.platform]} has publish history, so it can't be removed.`);
      }
      await tx.postTarget.delete({ where: { id: target.id } });
    }

    if (sharedChanged) {
      await tx.postMedia.deleteMany({ where: { postId } });
      await tx.postMedia.createMany({
        data: content.mediaIds.map((mediaId, position) => ({ postId, mediaId, position })),
      });
    }
    await tx.post.update({
      where: { id: postId },
      data: { title: content.title, notes: content.notes, proposedAt: content.proposedAt },
    });
    await audit(tx, { actor: "OWNER", action: "post.edited", postId });
    return tx.post.findUniqueOrThrow({ where: { id: postId }, include: postInclude });
  });
}

// --- Approval and schedule ---

/** Approves every platform still in DRAFT. With a time, also puts them on the schedule. */
export async function approvePost(postId: string, at: Date | null, onConflict: OnConflict = "warn") {
  return db.$transaction(async (tx) => {
    const post = await lockPost(tx, postId);
    if (post.archivedAt) throw new AppError("Restore this post before approving it.");
    const drafts = post.targets.filter((t) => t.status === "DRAFT");
    if (drafts.length === 0) throw new AppError("There is nothing left to approve on this post.");
    if (at) requireFuture(at);

    const problems = drafts.flatMap((target) => {
      requirePlatform(post.brand, target.platform);
      return issuesFor(post, target)
        .filter((issue) => issue.level === "error")
        .map((issue) => issue.message);
    });
    problems.push(...drafts.flatMap((target) => connectionProblem(post.brand, target.platform) ?? []));
    if (problems.length > 0) throw new AppError(problems.join(" "), "NOT_READY", 422, { problems });

    // Slots are worked out before anything changes, so a warning leaves the post untouched.
    const slots = at ? await findSlots(tx, post, drafts, at, onConflict) : null;
    for (const target of drafts) {
      await tx.postTarget.update({
        where: { id: target.id },
        data: { status: "APPROVED", approvedAt: new Date(), approvedInPractice: isPracticeMode() },
      });
      await audit(tx, { actor: "OWNER", action: "target.approved", postId, targetId: target.id });
      const slot = slots?.get(target.id);
      if (slot) await putOnSchedule(tx, target, slot);
    }
  });
}

/** Schedules an approved post, or moves a scheduled one to a new time. */
export async function scheduleTarget(targetId: string, at: Date, onConflict: OnConflict = "warn") {
  return db.$transaction(async (tx) => {
    const { post, target } = await lockTarget(tx, targetId);
    if (target.status !== "APPROVED" && target.status !== "SCHEDULED") {
      throw new AppError("Only an approved post can be scheduled.");
    }
    requireFuture(at);
    requirePlatform(post.brand, target.platform);
    const slot = (await findSlots(tx, post, [target], at, onConflict)).get(target.id)!;
    await putOnSchedule(tx, target, slot);
  });
}

export async function unscheduleTarget(targetId: string) {
  return db.$transaction(async (tx) => {
    const { target } = await lockTarget(tx, targetId);
    if (target.status !== "SCHEDULED") throw new AppError("This post is not on the schedule.");
    await tx.postTarget.update({
      where: { id: targetId },
      data: { status: "APPROVED", scheduledAt: null, limitOverride: false },
    });
    await audit(tx, { actor: "OWNER", action: "target.unscheduled", postId: target.postId, targetId });
  });
}

/** Puts a failed post back on the schedule, right away unless a time is given. */
export async function retryTarget(
  targetId: string,
  options: { at?: Date; onConflict?: OnConflict; confirmedNotLive?: boolean } = {},
) {
  return db.$transaction(async (tx) => {
    const { post, target } = await lockTarget(tx, targetId);
    if (target.status !== "FAILED") throw new AppError("Only a failed post can be retried.");
    if (target.errorCode === OUTCOME_UNKNOWN && !options.confirmedNotLive) throw unresolved(target);
    requirePlatform(post.brand, target.platform);
    if (options.at) requireFuture(options.at);
    const at = options.at ?? new Date();
    const slot = (await findSlots(tx, post, [target], at, options.onConflict ?? "warn")).get(target.id)!;
    await putOnSchedule(tx, target, slot, {
      action: "target.retried",
      ...(options.confirmedNotLive ? { confirmedNotLive: true } : {}),
    });
  });
}

/** For an unclear result: the owner checked and the post is live. */
export async function markLive(targetId: string, externalUrl: string) {
  const url = z.url({ protocol: /^https$/, error: "Paste the post's https:// link." }).parse(externalUrl.trim());
  return db.$transaction(async (tx) => {
    const { target } = await lockTarget(tx, targetId);
    if (target.status !== "FAILED" || target.errorCode !== OUTCOME_UNKNOWN) {
      throw new AppError("Only a post with an unclear result can be marked live.");
    }
    await tx.publishAttempt.update({
      where: { id: target.currentAttemptId! },
      data: { outcome: "SUCCEEDED", externalUrl: url },
    });
    await tx.postTarget.update({
      where: { id: targetId },
      data: {
        status: "PUBLISHED",
        publishedAt: target.scheduledAt,
        externalUrl: url,
        errorCode: null,
        errorMessage: null,
      },
    });
    await audit(tx, { actor: "OWNER", action: "target.marked_live", postId: target.postId, targetId, detail: { url } });
  });
}

// --- Archive ---

export async function archivePost(postId: string) {
  return db.$transaction(async (tx) => {
    const post = await lockPost(tx, postId);
    if (post.targets.some((t) => t.status === "PUBLISHING")) {
      throw new AppError("This post is publishing right now. Try again in a minute.");
    }
    await tx.postTarget.updateMany({
      where: { postId, status: { in: ["APPROVED", "SCHEDULED"] } },
      data: backToDraft,
    });
    await tx.post.update({ where: { id: postId }, data: { archivedAt: new Date() } });
    await audit(tx, { actor: "OWNER", action: "post.archived", postId });
  });
}

export async function restorePost(postId: string) {
  return db.$transaction(async (tx) => {
    await lockPost(tx, postId);
    await tx.post.update({ where: { id: postId }, data: { archivedAt: null } });
    await audit(tx, { actor: "OWNER", action: "post.restored", postId });
  });
}

// --- Helpers ---

export const issuesFor = (post: FullPost, target: Pick<Target, "platform" | "caption">) =>
  checkPost(target.platform, {
    title: post.title,
    caption: target.caption,
    media: post.media.map((m) => m.media),
  });

const isSent = (target: Target) => target.status === "PUBLISHING" || target.status === "PUBLISHED";

const backToDraft = {
  status: "DRAFT",
  approvedAt: null,
  scheduledAt: null,
  limitOverride: false,
  errorCode: null,
  errorMessage: null,
} satisfies Prisma.PostTargetUpdateManyMutationInput;

const unresolved = (target: Target) =>
  new AppError(
    `${PLATFORM_NAMES[target.platform]} never confirmed whether this post went live. Check the account first, then mark it live or retry.`,
    OUTCOME_UNKNOWN,
    409,
  );

function requirePlatform(brand: FullPost["brand"], platform: Platform) {
  const settings = brand.platforms.find((p) => p.platform === platform);
  if (!settings?.enabled) {
    throw new AppError(`${PLATFORM_NAMES[platform]} is turned off for ${brand.name}.`, "PLATFORM_OFF");
  }
  return settings;
}

function requireFuture(at: Date) {
  // One minute of slack, because the time picker has no seconds.
  if (at.getTime() < Date.now() - 60_000) {
    throw new AppError(`${formatDateTime(at)} has already passed. Pick a later time.`, "TIME_PASSED");
  }
}

async function checkMedia(tx: Tx, mediaIds: string[]) {
  if (new Set(mediaIds).size !== mediaIds.length) throw new AppError("The same file is in this post twice.");
  const media = await tx.mediaAsset.findMany({ where: { id: { in: mediaIds } } });
  if (media.length !== mediaIds.length) throw notFound("One of the media files");
  const problem = checkMediaSet(media)[0];
  if (problem) throw new AppError(problem.message);
}

/** Locks the post and its targets, so the worker and other tabs wait their turn. */
async function lockPost(tx: Tx, postId: string): Promise<FullPost> {
  await tx.$queryRaw`SELECT id FROM "Post" WHERE id = ${postId} FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM "PostTarget" WHERE "postId" = ${postId} ORDER BY id FOR UPDATE`;
  const post = await tx.post.findUnique({ where: { id: postId }, include: postInclude });
  if (!post) throw notFound("That post");
  return post;
}

async function lockTarget(tx: Tx, targetId: string) {
  const found = await tx.postTarget.findUnique({ where: { id: targetId }, select: { postId: true } });
  if (!found) throw notFound("That post");
  const post = await lockPost(tx, found.postId);
  if (post.archivedAt) throw new AppError("Restore this post first.");
  const target = post.targets.find((t) => t.id === targetId);
  if (!target) throw notFound("That post");
  return { post, target };
}

/** Outside practice mode, a post needs an account to go to. */
function connectionProblem(brand: FullPost["brand"], platform: Platform) {
  if (isPracticeMode() || requirePlatform(brand, platform).bufferChannelId) return null;
  return `Connect ${brand.name}'s ${PLATFORM_NAMES[platform]} to Buffer under Brands first.`;
}

interface Slot {
  at: Date;
  override: boolean;
}

async function findSlots(tx: Tx, post: FullPost, targets: Target[], at: Date, onConflict: OnConflict) {
  const slots = new Map<string, Slot>();
  const conflicts: SlotConflict[] = [];
  const unconnected = targets.flatMap((target) => connectionProblem(post.brand, target.platform) ?? []);
  if (unconnected.length > 0) throw new AppError(unconnected.join(" "), "NOT_CONNECTED");
  // Targets come sorted by platform, so locks are always taken in the same order.
  for (const target of targets) {
    await lockSchedule(tx, post.brandId, target.platform);
    const limits = requirePlatform(post.brand, target.platform);
    const conflict = await findConflict(tx, limits, at, { exceptTargetId: target.id });
    if (conflict && onConflict === "warn") conflicts.push(conflict);
    if (conflict && onConflict === "next" && !conflict.nextOpen) {
      throw new AppError(`${PLATFORM_NAMES[target.platform]} has no open slot in the next 60 days.`);
    }
    const open = conflict && onConflict === "next" ? new Date(conflict.nextOpen!) : at;
    slots.set(target.id, { at: open, override: conflict !== null && onConflict === "override" });
  }
  if (conflicts.length > 0) {
    throw new AppError(conflicts.map((c) => c.message).join(" "), "SLOT_CONFLICT", 409, { conflicts });
  }
  return slots;
}

async function putOnSchedule(
  tx: Tx,
  target: Target,
  slot: Slot,
  { action = "target.scheduled", ...detail }: { action?: string; confirmedNotLive?: boolean } = {},
) {
  await tx.postTarget.update({
    where: { id: target.id },
    data: {
      status: "SCHEDULED",
      // Scheduling is the owner acting in the current mode, so it counts as approval for it.
      approvedInPractice: isPracticeMode(),
      scheduledAt: slot.at,
      limitOverride: slot.override,
      errorCode: null,
      errorMessage: null,
    },
  });
  await audit(tx, {
    actor: "OWNER",
    action,
    postId: target.postId,
    targetId: target.id,
    detail: { ...detail, at: slot.at.toISOString(), ...(slot.override ? { limitOverride: true } : {}) },
  });
}
