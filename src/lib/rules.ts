import { CAPTION_LIMITS, captionLength, findHashtags, findMentions, hasLink } from "./caption";
import { Platform, PLATFORM_NAMES } from "./platforms";

/**
 * What each platform accepts. Shared by the composer, the queue, the bot API and the adapters.
 *
 * Checked December 2026 against:
 * - https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media
 * - https://support.google.com/youtube/answer/15424877
 * - https://docs.x.com/x-api/media/quickstart/best-practices
 * - https://developers.tiktok.com/doc/content-posting-api-media-requirements
 */

/** The owner's own rule. Instagram and YouTube both allow longer vertical videos than this. */
export const SHORT_VIDEO_MAX_SECONDS = 60;

export const MAX_IMAGES = 10;
export const MAX_VIDEO_BYTES = 250 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

const MB = 1024 * 1024;

export interface RuleMedia {
  kind: "IMAGE" | "VIDEO";
  mimeType: string;
  bytes: number;
  width: number;
  height: number;
  durationMs: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
  fps: number | null;
}

/** An error blocks approval. A warning is only shown. */
export interface Issue {
  level: "error" | "warning";
  message: string;
}

const isVertical = (m: RuleMedia) => Math.abs(m.width / m.height - 9 / 16) < 0.02;

/** Rules that hold on every platform: one video, or up to ten images. */
export function checkMediaSet(media: RuleMedia[]): Issue[] {
  const videos = media.filter((m) => m.kind === "VIDEO").length;
  if (videos > 1) return [{ level: "error", message: "A post can have only one video." }];
  if (videos === 1 && media.length > 1) {
    return [{ level: "error", message: "A post can have one video or images, not both." }];
  }
  if (media.length > MAX_IMAGES) {
    return [{ level: "error", message: `A post can have up to ${MAX_IMAGES} images.` }];
  }
  return [];
}

export function checkPost(
  platform: Platform,
  post: { title: string; caption: string; media: RuleMedia[] },
): Issue[] {
  const name = PLATFORM_NAMES[platform];
  const { title, caption, media } = post;
  const issues = checkMediaSet(media);
  const error = (message: string) => issues.push({ level: "error", message });
  const warn = (message: string) => issues.push({ level: "warning", message });

  const length = captionLength(platform, caption);
  const limit = CAPTION_LIMITS[platform];
  if (length > limit) error(`${name} allows ${limit} characters. This is ${length}.`);

  const video = media.find((m) => m.kind === "VIDEO");
  const images = media.filter((m) => m.kind === "IMAGE");
  const seconds = (video?.durationMs ?? 0) / 1000;

  if (video) {
    if (video.fps !== null && (video.fps > 60.5 || (platform !== Platform.X && video.fps < 22.9))) {
      error(`${name} needs ${platform === Platform.X ? "60 frames per second or fewer" : "23 to 60 frames per second"}. This video has ${Math.round(video.fps)}.`);
    }
    if (platform === Platform.X ? video.videoCodec !== "h264" : !["h264", "hevc"].includes(video.videoCodec ?? "")) {
      error(`${name} needs ${platform === Platform.X ? "H.264" : "H.264 or H.265"} video. This one is ${video.videoCodec ?? "unknown"}.`);
    }
    if (video.audioCodec !== null && video.audioCodec !== "aac" && platform !== Platform.YOUTUBE) {
      warn(`${name} may reject ${video.audioCodec} audio. AAC is the safe choice.`);
    }
  }

  switch (platform) {
    case Platform.INSTAGRAM: {
      if (media.length === 0) error("Instagram needs a video or at least one image.");
      if (findHashtags(caption).length > 30) error("Instagram allows 30 hashtags.");
      if (findMentions(caption).length > 20) error("Instagram allows 20 @mentions.");
      if (video) {
        checkShortVideo("Instagram Reels", video);
        if (seconds < 3) error("Instagram Reels must be at least 3 seconds.");
        if (video.width > 1920) error("Instagram allows video up to 1920 pixels wide.");
      }
      images.forEach((image, i) => {
        const ratio = image.width / image.height;
        // Small allowance for rounding, such as 1080 x 1351.
        if (ratio < 0.795 || ratio > 1.915) {
          error(`Image ${i + 1} is ${image.width} x ${image.height}. Instagram needs a shape between 4:5 (tall) and 1.91:1 (wide).`);
        }
      });
      break;
    }
    case Platform.YOUTUBE: {
      if (!video) error("YouTube needs a video. It does not accept photo-only posts.");
      else checkShortVideo("YouTube Shorts", video);
      if (!title.trim()) error("YouTube needs a title.");
      if (title.length > 100) error(`YouTube titles can be 100 characters. This is ${title.length}.`);
      if (/[<>]/.test(title + caption)) error("YouTube does not allow < or > in the title or description.");
      break;
    }
    case Platform.X: {
      if (!caption.trim() && media.length === 0) error("X needs text, an image or a video.");
      if (hasLink(caption)) warn("X charges more to publish a post with a link: about $0.20 instead of $0.015.");
      if (images.length > 4) error(`X allows 4 images. This post has ${images.length}.`);
      images.forEach((image, i) => {
        if (image.bytes > 5 * MB) error(`Image ${i + 1} is over X's 5 MB limit.`);
      });
      if (video && seconds < 0.5) error("X needs a video of at least half a second.");
      if (video) {
        const ratio = video.width / video.height;
        if (ratio < 1 / 3 || ratio > 3) error("X needs a video shape between 1:3 and 3:1.");
        if (video.width > 1280 || video.height > 1280) {
          warn("X recommends 720p video. This one is larger, so X may reject or shrink it.");
        }
      }
      break;
    }
    case Platform.TIKTOK: {
      if (!video) error("TikTok posts from this app need a video.");
      if (video) {
        if (Math.min(video.width, video.height) < 360) error("TikTok needs video at least 360 pixels on each side.");
        if (Math.max(video.width, video.height) > 4096) error("TikTok allows video up to 4096 pixels on each side.");
        if (seconds > 600) error("TikTok allows videos up to 10 minutes.");
        else if (seconds > 180) warn("Not every TikTok account can post videos over 3 minutes.");
        if (!isVertical(video)) warn("TikTok works best with vertical 9:16 video.");
      }
      break;
    }
  }
  return issues;

  function checkShortVideo(format: string, v: RuleMedia) {
    if (!isVertical(v)) error(`${format} must be vertical 9:16. This video is ${v.width} x ${v.height}.`);
    if (seconds > SHORT_VIDEO_MAX_SECONDS) {
      error(`${format} must be ${SHORT_VIDEO_MAX_SECONDS} seconds or less. This video is ${Math.ceil(seconds)} seconds.`);
    }
  }
}
