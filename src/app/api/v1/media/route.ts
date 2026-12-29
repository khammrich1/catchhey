import { requireApiKey } from "@/server/api-keys";
import { route } from "@/server/http";
import { receiveUpload } from "@/server/media/upload";
import { mediaView } from "@/server/views";

export const POST = route(async (request) => {
  await requireApiKey(request);
  return Response.json(mediaView(await receiveUpload(request, "BOT")), { status: 201 });
});
