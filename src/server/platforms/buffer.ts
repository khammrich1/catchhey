import { setTimeout as wait } from "node:timers/promises";
import sharp from "sharp";
import { Platform, PLATFORM_NAMES } from "@/lib/platforms";
import { checkPost } from "@/lib/rules";
import { storage } from "../storage";
import {
  BufferError,
  channelProblem,
  readAll,
  type BufferChannel,
  type BufferClient,
  type BufferPost,
} from "./buffer-client";
import {
  PublishError,
  type PlatformAdapter,
  type PlatformHealth,
  type PublishAccount,
  type PublishContext,
  type PublishMedia,
  type PublishRequest,
  type PublishResult,
} from "./types";

/** Instagram accepts only JPEG up to 8 MB. */
const INSTAGRAM_IMAGE_BYTES = 8 * 1024 * 1024;

/** Replies that mean Buffer checked the post and did not create it. Others might come after it did. */
const REFUSALS = new Set(["InvalidInputError", "LimitReachedError", "NotFoundError", "UnauthorizedError"]);

/** Uploading must leave time to create the post and hear back before the publisher gives up. */
const UPLOAD_LIMIT_MS = 12 * 60_000;
const CONFIRM_LIMIT_MS = 6 * 60_000;
/** Seconds between checks. Buffer's free plan has a small monthly request limit. */
const CHECK_AFTER = [4, 6, 10, 20, 30, 45];

/**
 * Publishes through the owner's Buffer account. Each post is handed over only when it is due,
 * with "share now", so until then it can still be edited or stopped here.
 */
export class BufferAdapter implements PlatformAdapter {
  readonly isPractice = false;

  constructor(
    readonly platform: Platform,
    private readonly client: BufferClient,
    private readonly checkAfter = CHECK_AFTER,
  ) {}

  validate(request: PublishRequest) {
    return checkPost(this.platform, request);
  }

  async publish(request: PublishRequest, context: PublishContext) {
    const { account, signal } = context;
    if (!account) {
      throw new PublishError("NOT_CONNECTED", `Connect this brand's ${PLATFORM_NAMES[this.platform]} to Buffer under Brands.`);
    }

    // Nothing has been posted until createPost runs, so any failure in here is safe to retry.
    const assets = await beforePosting(async () => {
      await this.checkChannel(account, signal);
      return this.uploadMedia(request.media, account, AbortSignal.any([signal, AbortSignal.timeout(UPLOAD_LIMIT_MS)]));
    });

    const post = await this.createPost(request, account, assets, signal);
    await context.onAccepted(post.id);
    return this.waitForResult(post, signal);
  }

  async lookup(externalId: string, signal: AbortSignal) {
    return this.resultOf(await this.client.getPost(externalId, signal));
  }

  /** Buffer keeps the platform logins, and its key does not expire. */
  async refreshToken() {}

  async getHealth(account: PublishAccount | null): Promise<PlatformHealth> {
    if (!account) return { status: "needs_reconnect", message: "Not connected to Buffer." };
    try {
      const problem = blocker(await this.client.getChannel(account.channelId), this.platform);
      return problem ? { status: "needs_reconnect", message: problem } : { status: "ok", message: "Connected through Buffer." };
    } catch (error) {
      return { status: "unavailable", message: (error as Error).message };
    }
  }

  private async checkChannel(account: PublishAccount, signal: AbortSignal) {
    const problem = blocker(await this.client.getChannel(account.channelId, signal), this.platform);
    if (problem) throw new PublishError("NOT_CONNECTED", problem);
  }

  private async uploadMedia(media: PublishMedia[], account: PublishAccount, signal: AbortSignal) {
    const assets: object[] = [];
    for (const item of media) {
      const file = await this.prepareFile(item);
      const id = await this.client.uploadFile({ ...file, organizationId: account.organizationId }, signal);
      assets.push(item.kind === "VIDEO" ? { video: { id } } : { image: { id } });
    }
    return assets;
  }

  private async prepareFile(item: PublishMedia) {
    const store = storage(item.storageDriver);
    const extension = item.storageKey.split(".").pop()!;
    const mustConvert =
      this.platform === Platform.INSTAGRAM &&
      item.kind === "IMAGE" &&
      (item.mimeType !== "image/jpeg" || item.bytes > INSTAGRAM_IMAGE_BYTES);
    if (!mustConvert) {
      return {
        name: `${item.id}.${extension}`,
        bytes: item.bytes,
        read: async (range: { start: number; end: number }) => readAll(await store.read(item.storageKey, range)),
      };
    }
    const jpeg = await sharp(await readAll(await store.read(item.storageKey)))
      .rotate()
      .resize({ width: 1440, withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .toColorspace("srgb")
      .jpeg({ quality: 92 })
      .toBuffer();
    return {
      name: `${item.id}.jpg`,
      bytes: jpeg.length,
      read: async ({ start, end }: { start: number; end: number }) => jpeg.subarray(start, end + 1),
    };
  }

  private async createPost(request: PublishRequest, account: PublishAccount, assets: object[], signal: AbortSignal) {
    const startedAt = new Date();
    const input = {
      channelId: account.channelId,
      text: request.caption,
      schedulingType: "automatic",
      mode: "shareNow",
      assets,
      metadata: this.metadata(request, account),
    };
    try {
      const reply = await this.client.createPost(input, signal);
      if (reply.post) return reply.post;
      if (REFUSALS.has(reply.__typename)) throw new PublishError("BUFFER_REFUSED", reply.message, reply);
      throw new Error(reply.message);
    } catch (error) {
      if (error instanceof PublishError) throw error;
      if (error instanceof BufferError && error.refused) throw new PublishError(error.code, error.message, error.payload);
      // No clear answer. Buffer cannot de-duplicate requests, so look for the post, never resend.
      const found = await this.findPost(request.caption, account, startedAt, signal).catch(() => null);
      if (found) return found;
      throw error;
    }
  }

  private async findPost(caption: string, account: PublishAccount, startedAt: Date, signal: AbortSignal) {
    // Allows for this computer's clock being a little off.
    const since = new Date(startedAt.getTime() - 2 * 60_000);
    const posts = await this.client.recentPosts(
      { id: account.channelId, organizationId: account.organizationId },
      since,
      signal,
    );
    const matches = posts.filter((post) => post.text === caption);
    return matches.length === 1 ? matches[0]! : null;
  }

  private metadata(request: PublishRequest, account: PublishAccount) {
    switch (this.platform) {
      case Platform.INSTAGRAM: {
        const isVideo = request.media.some((m) => m.kind === "VIDEO");
        return { instagram: { type: isVideo ? "reel" : "post", shouldShareToFeed: true } };
      }
      case Platform.YOUTUBE:
        return {
          youtube: {
            type: "short",
            title: request.title,
            categoryId: account.youtubeCategoryId,
            privacy: "public",
            madeForKids: false,
          },
        };
      case Platform.TIKTOK:
        return { tiktok: { isBrandOrganic: account.tiktokPromotional } };
      case Platform.X:
        return undefined;
    }
  }

  private async waitForResult(post: BufferPost, signal: AbortSignal): Promise<PublishResult> {
    const deadline = Date.now() + CONFIRM_LIMIT_MS;
    let current = post;
    for (let check = 0; ; check++) {
      const result = this.resultOf(current);
      if (result) return result;
      if (Date.now() > deadline) throw new Error("Buffer has the post but has not said whether it is live yet.");
      await wait(this.checkAfter[Math.min(check, this.checkAfter.length - 1)]! * 1000, undefined, { signal });
      try {
        current = await this.client.getPost(post.id, signal);
      } catch (error) {
        // One failed check says nothing about the post itself. Out of requests means stop asking.
        if (error instanceof BufferError && error.refused) throw error;
      }
    }
  }

  private resultOf(post: BufferPost): PublishResult | null {
    if (post.status === "error") {
      throw new PublishError("PLATFORM_REFUSED", post.error?.message ?? "Buffer could not publish this post.", post);
    }
    if (post.status !== "sent") return null;
    return {
      externalId: post.id,
      externalUrl: post.externalLink,
      response: post,
    };
  }
}

function blocker(channel: BufferChannel, platform: Platform) {
  return (
    channelProblem(channel, platform) ??
    (channel.isQueuePaused ? "This account's queue is paused in Buffer. Resume it there." : null)
  );
}

async function beforePosting<T>(work: () => Promise<T>) {
  try {
    return await work();
  } catch (error) {
    if (error instanceof PublishError) throw error;
    if (error instanceof BufferError) throw new PublishError(error.code, error.message, error.payload);
    const reason = error instanceof Error ? error.message : String(error);
    throw new PublishError("BUFFER_UNREACHABLE", `The media could not be sent to Buffer, so nothing was posted. ${reason}`);
  }
}
