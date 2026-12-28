import { rm } from "node:fs/promises";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Platform } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { saveMedia } from "@/server/media/upload";
import { BufferAdapter } from "@/server/platforms/buffer";
import { BufferClient, channelProblem } from "@/server/platforms/buffer-client";
import { approvePost, createDraft, retryTarget } from "@/server/posts";
import { checkUnclear, publishDue } from "@/server/publisher";
import { storage } from "@/server/storage";
import { FakeBuffer } from "./fake-buffer";
import { getTarget, makeBrand, makeDraft, makeScheduled, resetDatabase } from "./helpers";
import { directory, makeImage, makeVideo } from "./media-files";

const mode = vi.hoisted(() => ({ current: "buffer" }));
vi.mock("@/server/env", async (original) => {
  const real = await original<typeof import("@/server/env")>();
  return { env: () => ({ ...real.env(), PUBLISH_MODE: mode.current }) };
});

let buffer: FakeBuffer;
let brandId: string;
beforeEach(async () => {
  mode.current = "buffer";
  buffer = new FakeBuffer();
  await buffer.start();
  await resetDatabase();
  brandId = (await makeBrand({ X: { bufferChannelId: "chan-1", bufferOrganizationId: "org-1" } })).id;
});
afterEach(() => buffer.stop());
beforeAll(() => vi.spyOn(console, "error").mockImplementation(() => undefined));
afterAll(() => rm(directory, { recursive: true, force: true }));

const adapters = (platform: Platform) =>
  new BufferAdapter(platform, new BufferClient("test-key", buffer.url, `${buffer.url}/uploads`), [0.01]);
const run = () => publishDue(adapters);

/** Schedules a post with media on one platform. */
async function makeMediaPost(platform: Platform, service: string, files: string[]) {
  buffer.channel.service = service;
  buffer.channel.type = "business";
  await db.brandPlatform.updateMany({ data: { bufferChannelId: null } });
  await db.brandPlatform.updateMany({
    where: { platform },
    data: { bufferChannelId: "chan-1", bufferOrganizationId: "org-1", youtubeCategoryId: "28" },
  });
  const media = [];
  for (const file of files) media.push(await saveMedia(file, "file", "OWNER"));
  const post = await createDraft(
    brandId,
    { title: "A title", mediaIds: media.map((m) => m.id), targets: [{ platform, caption: "hi" }] },
    { actor: "OWNER" },
  );
  await approvePost(post.id, new Date());
  return { media, targetId: post.targets[0]!.id };
}

describe("what reaches Buffer", () => {
  it("is an approved post, once, when it is due", async () => {
    await makeDraft(brandId, "not approved");
    await makeScheduled(brandId, new Date(Date.now() + 600_000), "later");
    const { targetId } = await makeScheduled(brandId, new Date(), "now");
    await Promise.all([run(), run(), run()]);
    await run();
    expect(buffer.posts.map((p) => p.input)).toEqual([
      expect.objectContaining({ channelId: "chan-1", text: "now", mode: "shareNow", schedulingType: "automatic" }),
    ]);
    const target = await getTarget(targetId);
    expect(target).toMatchObject({ status: "PUBLISHED", externalUrl: "https://x.com/airlock/status/post-1" });
    expect(target.attempts[0]).toMatchObject({ isPractice: false, externalId: "post-1" });
  });

  it("is never a post approved in practice mode", async () => {
    mode.current = "mock";
    const { targetId } = await makeScheduled(brandId);
    mode.current = "buffer";
    await run();
    expect(buffer.requests).toBe(0);
    expect(await getTarget(targetId)).toMatchObject({ status: "FAILED", errorCode: "MODE_CHANGED" });

    await retryTarget(targetId);
    await run();
    expect((await getTarget(targetId)).status).toBe("PUBLISHED");
  });

  it("does not count practice posts against the real daily cap", async () => {
    await db.brandPlatform.updateMany({ data: { dailyCap: 1 } });
    mode.current = "mock";
    await makeScheduled(brandId);
    await publishDue();
    mode.current = "buffer";
    const real = await makeDraft(brandId);
    await approvePost(real.postId, new Date());
    await run();
    expect((await getTarget(real.targetId)).status).toBe("PUBLISHED");
  });

  it("needs an account connected before approval", async () => {
    await db.brandPlatform.updateMany({ data: { bufferChannelId: null } });
    const { postId } = await makeDraft(brandId);
    await expect(approvePost(postId, new Date())).rejects.toThrow(/Connect Test Brand's X to Buffer/);
  });
});

describe("media", () => {
  it("sends a Reel as the original file", async () => {
    const { media, targetId } = await makeMediaPost("INSTAGRAM", "instagram", [makeVideo("reel.mp4")]);
    await run();
    expect((await getTarget(targetId)).status).toBe("PUBLISHED");
    expect(buffer.uploads).toMatchObject([{ name: `${media[0]!.id}.mp4`, organizationId: "org-1" }]);
    expect(buffer.uploads[0]!.body.length).toBe(media[0]!.bytes);
    expect(buffer.posts[0]!.input).toMatchObject({
      assets: [{ video: { id: "asset-0" } }],
      metadata: { instagram: { type: "reel", shouldShareToFeed: true } },
    });
  });

  it("turns carousel images into JPEG for Instagram, in order", async () => {
    await makeMediaPost("INSTAGRAM", "instagram", [await makeImage("a.png"), await makeImage("b.webp", 1080, 1350)]);
    await run();
    expect(buffer.posts[0]!.input).toMatchObject({
      assets: [{ image: { id: "asset-0" } }, { image: { id: "asset-1" } }],
      metadata: { instagram: { type: "post" } },
    });
    const formats = await Promise.all(buffer.uploads.map(async (u) => (await sharp(u.body).metadata()).format));
    expect(formats).toEqual(["jpeg", "jpeg"]);
  });

  it("sends YouTube and TikTok settings", async () => {
    const clip = makeVideo("short.mp4");
    await makeMediaPost("YOUTUBE", "youtube", [clip]);
    await run();
    await makeMediaPost("TIKTOK", "tiktok", [clip]);
    await run();
    expect(buffer.posts.map((p) => p.input.metadata)).toMatchObject([
      { youtube: { type: "short", title: "A title", categoryId: "28", privacy: "public", madeForKids: false } },
      { tiktok: { isBrandOrganic: true } },
    ]);
  });

  it("uploads big files in parts", async () => {
    const size = 70 * 1024 * 1024;
    const file = Buffer.alloc(size, 1);
    file[size - 1] = 9;
    const id = await new BufferClient("test-key", buffer.url, `${buffer.url}/uploads`).uploadFile({
      name: "big.mp4", bytes: size, organizationId: "org-1",
      read: async ({ start, end }) => file.subarray(start, end + 1),
    });
    expect(id).toBe("asset-0");
    expect(buffer.uploads[0]!.parts).toBe(3);
    expect(buffer.uploads[0]!.body.equals(file)).toBe(true);
  });

  it("can be retried when an upload fails, because nothing was posted", async () => {
    buffer.uploadStatus = 503;
    const { targetId } = await makeMediaPost("INSTAGRAM", "instagram", [await makeImage("c.jpg")]);
    await run();
    expect(buffer.posts).toEqual([]);
    expect(await getTarget(targetId)).toMatchObject({ status: "FAILED", errorCode: "HTTP_503" });
    await retryTarget(targetId);
  });

  it("does not post when a stored file is missing", async () => {
    const { media, targetId } = await makeMediaPost("INSTAGRAM", "instagram", [await makeImage("d.jpg")]);
    await storage().delete(media[0]!.storageKey);
    await run();
    expect(buffer.posts).toEqual([]);
    expect(await getTarget(targetId)).toMatchObject({ status: "FAILED", errorCode: "BUFFER_UNREACHABLE" });
  });
});

describe("when Buffer's answer is bad or missing", () => {
  it.each([
    ["invalid", "BUFFER_REFUSED"],
    ["rate-limit", "RATE_LIMIT_EXCEEDED"],
    ["unexpected", "OUTCOME_UNKNOWN"],
    ["drop-before-saving", "OUTCOME_UNKNOWN"],
  ] as const)("records a %s reply as %s", async (reply, code) => {
    buffer.createReply = reply;
    const { targetId } = await makeScheduled(brandId);
    await run();
    expect(await getTarget(targetId)).toMatchObject({ status: "FAILED", errorCode: code });
    expect(buffer.posts).toEqual([]);
  });

  it("finds the post, and does not send another, when the reply is lost", async () => {
    buffer.createReply = "drop-after-saving";
    const { targetId } = await makeScheduled(brandId);
    await run();
    await run();
    expect(buffer.posts).toHaveLength(1);
    expect((await getTarget(targetId)).status).toBe("PUBLISHED");
  });

  it("shows the platform's reason when Buffer could not publish", async () => {
    buffer.outcome = "error";
    const { targetId } = await makeScheduled(brandId);
    await run();
    expect(await getTarget(targetId)).toMatchObject({ status: "FAILED", errorMessage: "X says this is a duplicate." });
  });

  it("can ask Buffer again about a post it accepted but never confirmed", async () => {
    const { targetId } = await makeScheduled(brandId);
    await publishDue((platform) => {
      const adapter = adapters(platform);
      const publish = adapter.publish.bind(adapter);
      // The worker stops hearing back right after Buffer accepts the post.
      adapter.publish = (request, context) =>
        publish(request, { ...context, onAccepted: async (id) => { await context.onAccepted(id); throw new Error("lost"); } });
      return adapter;
    });
    expect(await getTarget(targetId)).toMatchObject({ status: "FAILED", errorCode: "OUTCOME_UNKNOWN" });
    buffer.outcome = "sending";
    expect(await checkUnclear(targetId, adapters)).toBe(false);
    buffer.outcome = "sent";
    expect(await checkUnclear(targetId, adapters)).toBe(true);
    expect((await getTarget(targetId)).status).toBe("PUBLISHED");
    expect(buffer.posts).toHaveLength(1);
  });

  it("does not post to a disconnected account", async () => {
    buffer.channel.isDisconnected = true;
    const { targetId } = await makeScheduled(brandId);
    await run();
    expect(buffer.posts).toEqual([]);
    expect((await getTarget(targetId)).errorMessage).toMatch(/Reconnect it in Buffer/);
  });
});

it("explains accounts that can't be used", () => {
  expect(channelProblem({ ...buffer.channel, service: "instagram", type: "profile" }, "INSTAGRAM")).toMatch(/Professional account/);
  expect(channelProblem(buffer.channel, "X")).toBeNull();
  expect(channelProblem(buffer.channel, "TIKTOK")).toMatch(/different platform/);
});
