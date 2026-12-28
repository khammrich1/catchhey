"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionResult, ConflictView } from "@/lib/action-result";
import { normalizeHashtag } from "@/lib/caption";
import { PLATFORMS, type Platform } from "@/lib/platforms";
import { YOUTUBE_CATEGORIES } from "@/lib/youtube";
import { fromInputValue } from "@/lib/time";
import { createApiKey } from "@/server/api-keys";
import { getOwner, signIn, signOut } from "@/server/auth";
import { db } from "@/server/db";
import { AppError } from "@/server/errors";
import { cachedChannels, channelProblem } from "@/server/platforms/buffer-client";
import * as posts from "@/server/posts";
import { checkUnclear } from "@/server/publisher";

// Every action checks the sign-in itself, because actions can be called without loading a page.

async function run<T>(work: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    if (!(await getOwner())) throw new AppError("You have been signed out. Reload the page and sign in.");
    const data = await work();
    revalidatePath("/", "layout");
    return { ok: true, data };
  } catch (error) {
    if (error instanceof AppError) {
      const conflicts = (error.details as { conflicts?: ConflictView[] } | undefined)?.conflicts;
      return { ok: false, message: error.message, conflicts };
    }
    if (error instanceof z.ZodError) return { ok: false, message: error.issues.map((i) => i.message).join(" ") };
    console.error(error);
    return { ok: false, message: "Something went wrong on the server. Nothing was changed." };
  }
}

const id = z.string().min(1).max(64);
const onConflict = z.enum(["warn", "next", "override"]);

/** Reads a date picker value as Los Angeles time. */
function parseTime(value: string | null) {
  if (!value) return null;
  const at = fromInputValue(z.string().parse(value));
  if (!at) throw new AppError("That time doesn't exist. Clocks skip an hour that night, so pick another time.");
  return at;
}

function requiredTime(value: string) {
  const at = parseTime(value);
  if (!at) throw new AppError("Pick a date and time.");
  return at;
}

export async function signInAction(_: string | null, form: FormData): Promise<string | null> {
  try {
    await signIn(String(form.get("email") ?? ""), String(form.get("password") ?? ""));
  } catch (error) {
    if (error instanceof AppError) return error.message;
    throw error;
  }
  redirect("/queue");
}

export async function signOutAction() {
  await signOut();
  redirect("/login");
}

export interface PostForm {
  title: string;
  notes: string;
  mediaIds: string[];
  proposedAt: string | null;
  targets: { platform: Platform; caption: string }[];
}

export const createPostAction = async (brandId: string, form: PostForm) =>
  run(async () => {
    const content = { ...form, proposedAt: parseTime(form.proposedAt) };
    return (await posts.createDraft(id.parse(brandId), content, { actor: "OWNER" })).id;
  });

export const updatePostAction = async (postId: string, form: PostForm) =>
  run(async () => {
    await posts.updatePost(id.parse(postId), { ...form, proposedAt: parseTime(form.proposedAt) });
  });

export const approveAction = async (postId: string, at: string | null, conflict: posts.OnConflict) =>
  run(() => posts.approvePost(id.parse(postId), parseTime(at), onConflict.parse(conflict)));

export const scheduleAction = async (targetId: string, at: string, conflict: posts.OnConflict) =>
  run(() => posts.scheduleTarget(id.parse(targetId), requiredTime(at), onConflict.parse(conflict)));

export const unscheduleAction = async (targetId: string) => run(() => posts.unscheduleTarget(id.parse(targetId)));

export const retryAction = async (
  targetId: string,
  options: { at: string | null; confirmedNotLive: boolean; onConflict: posts.OnConflict },
) =>
  run(() =>
    posts.retryTarget(id.parse(targetId), {
      at: parseTime(options.at) ?? undefined,
      confirmedNotLive: options.confirmedNotLive === true,
      onConflict: onConflict.parse(options.onConflict),
    }),
  );

export const markLiveAction = async (targetId: string, url: string) =>
  run(() => posts.markLive(id.parse(targetId), z.string().parse(url)));

export const archiveAction = async (postId: string) => run(() => posts.archivePost(id.parse(postId)));
export const restoreAction = async (postId: string) => run(() => posts.restorePost(id.parse(postId)));

const color = z.string().regex(/^#[0-9a-f]{6}$/i, "Colors must look like #1a2b3c.");
const short = z.string().trim().max(200);
const brandSchema = z.object({
  name: short.min(1, "The brand needs a name."),
  description: z.string().trim().max(1000),
  website: short.refine((v) => v === "" || /^https?:\/\//.test(v), "The website must start with https://."),
  primaryColor: color,
  secondaryColor: color,
  accentColor: color,
  headingFont: short,
  bodyFont: short,
  logoMediaId: z.string().nullable(),
  platforms: z.array(
    z.object({
      platform: z.enum(PLATFORMS),
      enabled: z.boolean(),
      handle: short,
      hashtags: z.string().max(2000),
      landingUrl: short,
      dailyCap: z.number("Enter a daily cap.").int().min(1, "The daily cap must be at least 1.").max(100),
      minGapMinutes: z.number("Enter a minimum gap.").int().min(0).max(1440, "The gap can be up to 1440 minutes."),
      bufferChannelId: z.string().max(100).nullable(),
      youtubeCategoryId: z
        .string()
        .refine((v) => YOUTUBE_CATEGORIES.some(([value]) => value === v), "Pick a YouTube category from the list."),
      tiktokPromotional: z.boolean(),
    }),
  ),
});
export type BrandForm = z.input<typeof brandSchema>;

export const saveBrandAction = async (brandId: string, form: BrandForm) =>
  run(async () => {
    id.parse(brandId);
    const { platforms, logoMediaId, ...brand } = brandSchema.parse(form);
    if (logoMediaId) {
      const logo = await db.mediaAsset.findUnique({ where: { id: logoMediaId } });
      if (logo?.kind !== "IMAGE") throw new AppError("The logo must be an image.");
    }
    const connections = await connect(brandId, platforms);
    await db.$transaction([
      db.brand.update({ where: { id: brandId }, data: { ...brand, logoMediaId, isPlaceholder: false } }),
      ...platforms.map(({ platform, hashtags, ...rest }) => {
        const data = {
          ...rest,
          ...connections.get(platform),
          hashtags: [...new Set(hashtags.split(/[\s,]+/).map(normalizeHashtag).filter(Boolean))],
        };
        return db.brandPlatform.upsert({
          where: { brandId_platform: { brandId, platform } },
          create: { brandId, platform, ...data },
          update: data,
        });
      }),
    ]);
  });

/** Works out which Buffer account each platform uses. Only a changed choice needs Buffer to answer. */
async function connect(brandId: string, chosen: z.output<typeof brandSchema>["platforms"]) {
  const saved = await db.brandPlatform.findMany({ where: { brandId } });
  const result = new Map<
    Platform,
    { bufferChannelId: string | null; bufferOrganizationId: string | null }
  >();
  for (const { platform, bufferChannelId } of chosen) {
    if (bufferChannelId === (saved.find((p) => p.platform === platform)?.bufferChannelId ?? null)) continue;
    if (!bufferChannelId) {
      result.set(platform, { bufferChannelId: null, bufferOrganizationId: null });
      continue;
    }
    const channel = (await cachedChannels().catch((error: Error) => Promise.reject(new AppError(error.message)))).find(
      (c) => c.id === bufferChannelId,
    );
    if (!channel) throw new AppError("That account is no longer in Buffer. Reload the page and pick again.");
    const problem = channelProblem(channel, platform);
    if (problem) throw new AppError(problem);
    const owner = await db.brandPlatform.findUnique({ where: { bufferChannelId }, include: { brand: true } });
    if (owner && owner.brandId !== brandId) {
      throw new AppError(`${channel.name} is already connected to ${owner.brand.name}. Disconnect it there first.`);
    }
    result.set(platform, { bufferChannelId, bufferOrganizationId: channel.organizationId });
  }
  return result;
}

/** Asks Buffer for the account list again, after connecting a new one there. */
export const refreshBufferAction = async () =>
  run(async () => {
    await cachedChannels(true).catch((error: Error) => Promise.reject(new AppError(error.message)));
  });

/** Asks Buffer again about a post it never confirmed. */
export const checkUnclearAction = async (targetId: string) =>
  run(async () => {
    if (!(await checkUnclear(id.parse(targetId)))) {
      throw new AppError("Buffer is still working on it. Check again in a few minutes.");
    }
  });

export const createKeyAction = async (name: string) =>
  run(() => createApiKey(short.min(1, "Give the key a name.").parse(name)));

export const revokeKeyAction = async (keyId: string) =>
  run(async () => {
    await db.apiKey.update({ where: { id: id.parse(keyId) }, data: { revokedAt: new Date() } });
  });
