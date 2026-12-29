import { readFile, rm } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { GET as getBrands } from "@/app/api/v1/brands/route";
import { POST as postDraft } from "@/app/api/v1/drafts/route";
import { POST as postMedia } from "@/app/api/v1/media/route";
import { GET as getQueue } from "@/app/api/v1/queue/route";
import { createApiKey } from "@/server/api-keys";
import { db } from "@/server/db";
import { publishDue } from "@/server/publisher";
import { makeBrand, resetDatabase, spyAdapter } from "./helpers";
import { directory, makeImage, makeVideo } from "./media-files";

let key: string;
beforeEach(async () => {
  await resetDatabase();
  await makeBrand({ X: { landingUrl: "https://airlock.tv/x", hashtags: ["#live"] }, TIKTOK: { enabled: false } });
  key = await createApiKey("Test bot");
});
afterAll(() => rm(directory, { recursive: true, force: true }));

const call = (url: string, init: RequestInit = {}, token: string | null = key) =>
  new Request(`http://localhost:3000${url}`, {
    ...init,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(init.headers as Record<string, string>) },
  });

const draft = (body: object, headers: Record<string, string> = {}) =>
  postDraft(call("/api/v1/drafts", { method: "POST", body: JSON.stringify(body), headers }));

async function upload(file: string) {
  const form = new FormData();
  form.append("file", new Blob([await readFile(file)]), path.basename(file));
  return postMedia(call("/api/v1/media", { method: "POST", body: form }));
}

describe("API keys", () => {
  it.each([
    ["brands", () => getBrands(call("/api/v1/brands", {}, null))],
    ["queue", () => getQueue(call("/api/v1/queue", {}, "gbe_wrong"))],
    ["drafts", () => postDraft(call("/api/v1/drafts", { method: "POST", body: "{}" }, null))],
    ["media", () => postMedia(call("/api/v1/media", { method: "POST" }, null))],
  ])("are required for %s", async (_, request) => {
    expect((await request()).status).toBe(401);
  });

  it("stop working when revoked", async () => {
    await db.apiKey.updateMany({ data: { revokedAt: new Date() } });
    expect((await getBrands(call("/api/v1/brands"))).status).toBe(401);
  });

  it("are stored only as a hash", async () => {
    expect(JSON.stringify(await db.apiKey.findMany())).not.toContain(key);
  });
});

describe("POST /api/v1/drafts", () => {
  it("creates a draft with the brand's link and hashtags", async () => {
    const response = await draft({ brand: "test-brand", platforms: ["X"], caption: "We are live" });
    expect(response.status).toBe(201);
    expect((await response.json()).platforms).toMatchObject([
      { platform: "X", status: "DRAFT", caption: "We are live\n\nhttps://airlock.tv/x\n\n#live" },
    ]);
  });

  it("never publishes, even with a suggested time that has passed", async () => {
    await draft({ brand: "test-brand", platforms: ["X"], caption: "hi", proposedAt: "2020-01-01T00:00:00Z" });
    const spy = spyAdapter();
    await publishDue(spy.factory);
    expect(spy.calls).toEqual([]);
    expect(await db.postTarget.findMany()).toMatchObject([{ status: "DRAFT", approvedAt: null, scheduledAt: null }]);
  });

  it.each(["status", "scheduledAt", "approvedAt", "publish"])("refuses a %s field", async (field) => {
    const response = await draft({ brand: "test-brand", platforms: ["X"], caption: "hi", [field]: "APPROVED" });
    expect(response.status).toBe(400);
    expect(await db.post.count()).toBe(0);
  });

  it("returns the same draft when a request is repeated, even at the same moment", async () => {
    const send = () => draft({ brand: "test-brand", platforms: ["X"], caption: "hi" }, { "idempotency-key": "abc" });
    const responses = await Promise.all([send(), send(), send()]);
    const ids = await Promise.all(responses.map(async (r) => (await r.json()).id));
    expect(new Set(ids).size).toBe(1);
    expect(await db.post.count()).toBe(1);
  });

  it("explains bad input", async () => {
    expect((await draft({ brand: "nope", platforms: ["X"] })).status).toBe(404);
    expect((await draft({ brand: "test-brand", platforms: ["TIKTOK"] })).status).toBe(400);
    expect((await draft({ brand: "test-brand", platforms: ["X"], mediaIds: ["nope"] })).status).toBe(404);
    expect((await postDraft(call("/api/v1/drafts", { method: "POST", body: "not json" }))).status).toBe(400);
  });

  it("tells the bot what would block approval", async () => {
    const body = await (await draft({ brand: "test-brand", platforms: ["YOUTUBE"], caption: "hi" })).json();
    expect(body.platforms[0].issues.map((i: { message: string }) => i.message)).toContain(
      "YouTube needs a video. It does not accept photo-only posts.",
    );
  });
});

describe("POST /api/v1/media", () => {
  it("accepts a video and reports what it found", async () => {
    const response = await upload(makeVideo("clip.mp4"));
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      kind: "VIDEO", mimeType: "video/mp4", width: 360, height: 640, videoCodec: "h264", audioCodec: "aac", fps: 30,
    });
  });

  it("reads a phone video that is stored sideways as vertical", async () => {
    const response = await upload(makeVideo("phone.mov", { size: "640x360", rotate: 90 }));
    expect(await response.json()).toMatchObject({ mimeType: "video/quicktime", width: 360, height: 640 });
  });

  it.each(["shot.png", "shot.jpg", "shot.webp"])("accepts %s and can attach it to a draft", async (name) => {
    const { id } = await (await upload(await makeImage(name))).json();
    const response = await draft({ brand: "test-brand", platforms: ["INSTAGRAM"], caption: "hi", mediaIds: [id] });
    expect((await response.json()).platforms[0].issues).toEqual([]);
  });

  it("goes by what is in the file, not its name", async () => {
    const response = await upload(await makeImage("real.gif"));
    expect(response.status).toBe(415);
    const text = new FormData();
    text.append("file", new Blob(["#EXTM3U\nfile:///etc/passwd"]), "video.mp4");
    expect((await postMedia(call("/api/v1/media", { method: "POST", body: text }))).status).toBe(415);
  });

  it("refuses a request without a file", async () => {
    const form = new FormData();
    form.append("other", "x");
    expect((await postMedia(call("/api/v1/media", { method: "POST", body: form }))).status).toBe(400);
  });
});

describe("GET /api/v1/queue", () => {
  it("filters by status and pages through results", async () => {
    for (const caption of ["one", "two", "three"]) await draft({ brand: "test-brand", platforms: ["X"], caption });
    const first = await (await getQueue(call("/api/v1/queue?status=DRAFT&limit=2"))).json();
    expect(first.posts).toHaveLength(2);
    const second = await (await getQueue(call(`/api/v1/queue?status=DRAFT&limit=2&cursor=${first.nextCursor}`))).json();
    expect(second.posts).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
    expect((await (await getQueue(call("/api/v1/queue?status=PUBLISHED"))).json()).posts).toEqual([]);
  });
});

describe("GET /api/v1/brands", () => {
  it("lists enabled platforms only", async () => {
    const { brands } = await (await getBrands(call("/api/v1/brands"))).json();
    expect(brands[0].platforms.map((p: { platform: string }) => p.platform)).toEqual(["INSTAGRAM", "YOUTUBE", "X"]);
  });
});
