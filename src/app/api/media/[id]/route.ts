import { requireOwnerApi } from "@/server/auth";
import { db } from "@/server/db";
import { notFound } from "@/server/errors";
import { route } from "@/server/http";
import { serveMedia } from "@/server/media/serve";

export const GET = route(async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
  await requireOwnerApi(request);
  const asset = await db.mediaAsset.findUnique({ where: { id: (await params).id } });
  if (!asset) throw notFound("That file");
  return serveMedia(asset, request, new URL(request.url).searchParams.has("poster"));
});
