import type { MediaAsset } from "@/generated/prisma/client";
import type { RuleMedia } from "@/lib/rules";
import { env } from "./env";
import { issuesFor, type FullPost } from "./posts";

/** Plain objects that are safe to send to the browser or a bot. */

export interface MediaView extends RuleMedia {
  id: string;
  originalName: string;
}

export const mediaView = (m: MediaAsset): MediaView => ({
  id: m.id,
  originalName: m.originalName,
  kind: m.kind,
  mimeType: m.mimeType,
  bytes: m.bytes,
  width: m.width,
  height: m.height,
  durationMs: m.durationMs,
  videoCodec: m.videoCodec,
  audioCodec: m.audioCodec,
  fps: m.fps,
});

/** What a bot sees of a post. */
export const botPostView = (post: FullPost) => ({
  id: post.id,
  brand: post.brand.slug,
  title: post.title,
  notes: post.notes,
  proposedAt: post.proposedAt?.toISOString() ?? null,
  archived: post.archivedAt !== null,
  createdAt: post.createdAt.toISOString(),
  reviewUrl: new URL(`/posts/${post.id}`, env().APP_URL).href,
  media: post.media.map((m) => mediaView(m.media)),
  platforms: post.targets.map((target) => ({
    platform: target.platform,
    status: target.status,
    caption: target.caption,
    scheduledAt: target.scheduledAt?.toISOString() ?? null,
    publishedAt: target.publishedAt?.toISOString() ?? null,
    externalUrl: target.externalUrl,
    error: target.errorMessage,
    issues: issuesFor(post, target),
  })),
});
