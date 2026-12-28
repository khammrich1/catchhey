import { db } from "@/server/db";
import { route } from "@/server/http";

export const dynamic = "force-dynamic";

export const GET = route(async () => {
  await db.$queryRaw`SELECT 1`;
  return Response.json({ ok: true });
});
