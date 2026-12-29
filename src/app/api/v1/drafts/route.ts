import { z } from "zod";
import { PLATFORMS } from "@/lib/platforms";
import { MAX_IMAGES } from "@/lib/rules";
import { requireApiKey } from "@/server/api-keys";
import { db } from "@/server/db";
import { notFound } from "@/server/errors";
import { readJson, route } from "@/server/http";
import { createDraft, postInclude } from "@/server/posts";
import { botPostView } from "@/server/views";

// Strict on purpose: a bot that sends "status" or "scheduledAt" gets an error, not a silent ignore.
const body = z.strictObject({
  brand: z.string(),
  platforms: z.array(z.enum(PLATFORMS)).min(1),
  caption: z.string().max(10_000).default(""),
  /** Different wording for some platforms. */
  captions: z.partialRecord(z.enum(PLATFORMS), z.string().max(10_000)).default({}),
  title: z.string().max(200).default(""),
  notes: z.string().max(2000).default(""),
  mediaIds: z.array(z.string()).max(MAX_IMAGES).default([]),
  /** A suggestion only. The owner sets the real time when approving. */
  proposedAt: z.iso.datetime({ offset: true }).nullable().default(null),
  addBrandDefaults: z.boolean().default(true),
});

const idempotencyHeader = z.string().min(1).max(200).nullable();

/** Creates a draft for review. There is no way to approve, schedule or publish through this API. */
export const POST = route(async (request) => {
  const apiKey = await requireApiKey(request);
  const idempotencyKey = idempotencyHeader.parse(request.headers.get("idempotency-key")) ?? undefined;
  const input = body.parse(await readJson(request));

  const repeat = async () => {
    if (!idempotencyKey) return null;
    const post = await db.post.findUnique({
      where: { apiKeyId_idempotencyKey: { apiKeyId: apiKey.id, idempotencyKey } },
      include: postInclude,
    });
    return post && Response.json(botPostView(post), { headers: { "Idempotent-Replay": "true" } });
  };
  const earlier = await repeat();
  if (earlier) return earlier;

  const brand = await db.brand.findUnique({ where: { slug: input.brand } });
  if (!brand) throw notFound(`Brand "${input.brand}"`);
  try {
    const post = await createDraft(
      brand.id,
      {
        title: input.title,
        notes: input.notes,
        mediaIds: input.mediaIds,
        proposedAt: input.proposedAt ? new Date(input.proposedAt) : null,
        targets: input.platforms.map((platform) => ({
          platform,
          caption: input.captions[platform] ?? input.caption,
        })),
      },
      { actor: "BOT", apiKeyId: apiKey.id, idempotencyKey, addBrandDefaults: input.addBrandDefaults },
    );
    return Response.json(botPostView(post), { status: 201 });
  } catch (error) {
    // Two identical requests at once: the second one hits the unique key, so return the first draft.
    const isDuplicate = (error as { code?: string }).code === "P2002";
    const first = isDuplicate ? await repeat() : null;
    if (first) return first;
    throw error;
  }
});
