import { requireOwnerApi } from "@/server/auth";
import { route } from "@/server/http";
import { receiveUpload } from "@/server/media/upload";
import { mediaView } from "@/server/views";

export const POST = route(async (request) => {
  await requireOwnerApi(request);
  return Response.json(mediaView(await receiveUpload(request, "OWNER")), { status: 201 });
});
