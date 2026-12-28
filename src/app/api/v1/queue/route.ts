import { z } from "zod";
import { requireApiKey } from "@/server/api-keys";
import { db } from "@/server/db";
import { route } from "@/server/http";
import { postInclude } from "@/server/posts";
import { botPostView } from "@/server/views";

const query = z.strictObject({
  brand: z.string().optional(),
  status: z.enum(["DRAFT", "APPROVED", "SCHEDULED", "PUBLISHING", "PUBLISHED", "FAILED"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().optional(),
});

/** Newest first. Without a status, returns every post that is not archived. */
export const GET = route(async (request) => {
  await requireApiKey(request);
  const { brand, status, limit, cursor } = query.parse(Object.fromEntries(new URL(request.url).searchParams));
  const posts = await db.post.findMany({
    where: {
      archivedAt: null,
      brand: brand ? { slug: brand } : undefined,
      targets: status ? { some: { status } } : undefined,
    },
    include: postInclude,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  });
  const page = posts.slice(0, limit);
  return Response.json({
    posts: page.map(botPostView),
    nextCursor: posts.length > limit ? page.at(-1)!.id : null,
  });
});
