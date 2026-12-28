import { describe, expect, it } from "vitest";
import { captionLength, withBrandDefaults } from "@/lib/caption";
import { checkPost, type RuleMedia } from "@/lib/rules";
import { fromInputValue, toInputValue } from "@/lib/time";
import { decryptToken, encryptToken, hashPassword, verifyPassword } from "@/server/crypto";
import { parseRange } from "@/server/media/serve";

const video = (over: Partial<RuleMedia> = {}): RuleMedia => ({
  kind: "VIDEO", mimeType: "video/mp4", bytes: 1e6, width: 1080, height: 1920, durationMs: 30_000,
  videoCodec: "h264", audioCodec: "aac", fps: 30, ...over,
});
const image = (over: Partial<RuleMedia> = {}): RuleMedia => ({
  ...video(), kind: "IMAGE", mimeType: "image/jpeg", width: 1080, height: 1080, durationMs: null, fps: null, ...over,
});
const errors = (platform: Parameters<typeof checkPost>[0], media: RuleMedia[], caption = "hi", title = "Title") =>
  checkPost(platform, { title, caption, media }).filter((i) => i.level === "error").map((i) => i.message);

describe("platform rules", () => {
  it("accepts a normal vertical short everywhere", () => {
    for (const p of ["INSTAGRAM", "YOUTUBE", "X", "TIKTOK"] as const) expect(errors(p, [video()])).toEqual([]);
  });
  it("needs vertical video of 60 seconds or less for Reels and Shorts", () => {
    for (const p of ["INSTAGRAM", "YOUTUBE"] as const) {
      expect(errors(p, [video({ durationMs: 61_000 })])[0]).toMatch(/60 seconds or less/);
      expect(errors(p, [video({ durationMs: 60_000 })])).toEqual([]);
      expect(errors(p, [video({ width: 1920, height: 1080 })])[0]).toMatch(/vertical 9:16/);
    }
  });
  it("refuses photo-only posts on YouTube and TikTok", () => {
    expect(errors("YOUTUBE", [image()])[0]).toMatch(/does not accept photo-only/);
    expect(errors("TIKTOK", [image()])[0]).toMatch(/need a video/);
  });
  it("limits images per platform", () => {
    expect(errors("INSTAGRAM", Array(10).fill(image()))).toEqual([]);
    expect(errors("INSTAGRAM", Array(11).fill(image()))[0]).toMatch(/up to 10/);
    expect(errors("X", Array(5).fill(image()))[0]).toMatch(/4 images/);
    expect(errors("INSTAGRAM", [image({ width: 1080, height: 1920 })])[0]).toMatch(/4:5/);
  });
  it("refuses mixing video and images", () => {
    expect(errors("INSTAGRAM", [video(), image()])[0]).toMatch(/not both/);
  });
  it("counts X links as 23 characters", () => {
    expect(captionLength("X", `https://airlock.tv/${"a".repeat(100)}`)).toBe(23);
  });
});

it("adds brand defaults without repeating them", () => {
  const defaults = { landingUrl: "https://airlock.tv/x", hashtags: ["#OBS", "#live"] };
  const once = withBrandDefaults("New #obs feature", defaults);
  expect(once).toBe("New #obs feature\n\nhttps://airlock.tv/x\n\n#live");
  expect(withBrandDefaults(once, defaults)).toBe(once);
});

describe("Los Angeles time", () => {
  it("handles winter and summer offsets", () => {
    expect(fromInputValue("2027-01-15T09:00")!.toISOString()).toBe("2027-01-15T17:00:00.000Z");
    expect(fromInputValue("2027-07-15T09:00")!.toISOString()).toBe("2027-07-15T16:00:00.000Z");
    expect(toInputValue(new Date("2027-07-15T16:00:00Z"))).toBe("2027-07-15T09:00");
  });
  it("refuses the hour skipped in spring", () => {
    expect(fromInputValue("2027-03-14T02:30")).toBeNull();
  });
});

describe("secrets", () => {
  it("encrypts tokens and refuses tampering or the wrong account", () => {
    const stored = encryptToken("secret-token", "account-1");
    expect(stored).not.toContain("secret-token");
    expect(decryptToken(stored, "account-1")).toBe("secret-token");
    expect(() => decryptToken(stored, "account-2")).toThrow();
    const [version, iv, tag] = stored.split(".");
    expect(() => decryptToken([version, iv, tag, "AAAA"].join("."), "account-1")).toThrow();
  });
  it("checks passwords", async () => {
    const hash = await hashPassword("correct horse battery");
    expect(await verifyPassword("correct horse battery", hash)).toBe(true);
    expect(await verifyPassword("wrong", hash)).toBe(false);
  });
});

it("reads byte ranges for video playback", () => {
  expect(parseRange("bytes=0-", 100)).toEqual({ start: 0, end: 99 });
  expect(parseRange("bytes=-10", 100)).toEqual({ start: 90, end: 99 });
  expect(parseRange(null, 100)).toBeUndefined();
  expect(() => parseRange("bytes=200-", 100)).toThrow();
});
