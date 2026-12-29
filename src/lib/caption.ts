import twitter from "twitter-text";
import { Platform } from "./platforms";

export const CAPTION_LIMITS: Record<Platform, number> = {
  INSTAGRAM: 2200,
  YOUTUBE: 5000,
  X: 280,
  TIKTOK: 2200,
};

/** Length as the platform counts it. X counts every link as 23 and most emoji as 2. */
export function captionLength(platform: Platform, caption: string) {
  if (platform === Platform.X) return twitter.parseTweet(caption).weightedLength;
  if (platform === Platform.YOUTUBE) return new TextEncoder().encode(caption).length;
  // Buffer counts every line break on Instagram as 2.
  if (platform === Platform.INSTAGRAM) return caption.length + (caption.match(/\n/g)?.length ?? 0);
  return caption.length;
}

export const findHashtags = (caption: string) => caption.match(/#[\p{L}\p{N}_]+/gu) ?? [];
export const findMentions = (caption: string) => caption.match(/(?<![\w@])@[\w.]+/g) ?? [];

/** "Airlock tv" or "#airlocktv" -> "#airlocktv" form. Empty if nothing usable is left. */
export function normalizeHashtag(raw: string) {
  const tag = raw.replace(/[^\p{L}\p{N}_]/gu, "");
  return tag ? `#${tag}` : "";
}

/** Adds the brand's tracked link and default hashtags, skipping any already in the text. */
export function withBrandDefaults(caption: string, defaults: { landingUrl: string; hashtags: string[] }) {
  const present = new Set(findHashtags(caption).map((tag) => tag.toLowerCase()));
  const tags = defaults.hashtags.filter((tag) => !present.has(tag.toLowerCase()));
  const link = defaults.landingUrl && !caption.includes(defaults.landingUrl) ? defaults.landingUrl : "";
  return [caption.trim(), link, tags.join(" ")].filter(Boolean).join("\n\n");
}
