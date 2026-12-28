import type { Platform, Prisma } from "@/generated/prisma/client";
import { PLATFORMS } from "@/lib/platforms";
import { db } from "@/server/db";
import type { AdapterFactory } from "@/server/platforms";
import { MockAdapter } from "@/server/platforms/mock";
import type { PublishContext, PublishRequest, PublishResult } from "@/server/platforms/types";
import { approvePost, createDraft } from "@/server/posts";

export async function resetDatabase() {
  await db.$executeRaw`TRUNCATE "User", "ApiKey", "Brand", "MediaAsset", "AuditEvent", "WorkerHeartbeat" CASCADE`;
}

export function makeBrand(
  settings: Partial<Record<Platform, Partial<Prisma.BrandPlatformCreateWithoutBrandInput>>> = {},
  slug = "test-brand",
) {
  return db.brand.create({
    data: {
      slug,
      name: "Test Brand",
      platforms: { create: PLATFORMS.map((platform) => ({ platform, dailyCap: 100, ...settings[platform] })) },
    },
  });
}

/** A text-only X post. The simplest thing that can publish. */
export async function makeDraft(brandId: string, caption = "Hello from the tests") {
  const post = await createDraft(brandId, { targets: [{ platform: "X", caption }] }, { actor: "OWNER" });
  return { postId: post.id, targetId: post.targets[0]!.id };
}

export async function makeScheduled(brandId: string, at = new Date(), caption?: string) {
  const ids = await makeDraft(brandId, caption);
  await approvePost(ids.postId, at, "override");
  return ids;
}

export const getTarget = (id: string) =>
  db.postTarget.findUniqueOrThrow({ where: { id }, include: { attempts: { orderBy: { number: "asc" } } } });

export const minutesFromNow = (minutes: number) => new Date(Date.now() + minutes * 60_000);

/** Moves a scheduled post's time without going through the app, to simulate time passing. */
export const setScheduledAt = (id: string, scheduledAt: Date) =>
  db.postTarget.update({ where: { id }, data: { scheduledAt } });

/** Mock adapter that counts calls and can be told how to behave. */
export function spyAdapter(
  behavior?: (request: PublishRequest, context: PublishContext) => Promise<PublishResult>,
) {
  const calls: string[] = [];
  class Spy extends MockAdapter {
    override async publish(request: PublishRequest, context: PublishContext) {
      calls.push(request.caption);
      return behavior ? behavior(request, context) : super.publish(request, context);
    }
  }
  const factory: AdapterFactory = (platform) => new Spy(platform);
  return { calls, factory };
}
