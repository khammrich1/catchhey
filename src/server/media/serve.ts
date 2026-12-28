import { Readable } from "node:stream";
import type { MediaAsset } from "@/generated/prisma/client";
import { AppError } from "../errors";
import { storage } from "../storage";

/** Sends a stored file to the browser. Supports byte ranges, which video playback needs. */
export async function serveMedia(asset: MediaAsset, request: Request, poster: boolean) {
  const store = storage(asset.storageDriver);
  const key = poster && asset.posterKey ? asset.posterKey : asset.storageKey;
  const headers = new Headers({ "Cache-Control": "private, max-age=3600" });

  const direct = await store.directUrl(key);
  if (direct) {
    headers.set("Location", direct);
    headers.set("Cache-Control", "private, no-store");
    return new Response(null, { status: 302, headers });
  }

  const isPoster = key === asset.posterKey;
  headers.set("Content-Type", isPoster ? "image/jpeg" : asset.mimeType);
  let range: { start: number; end: number } | undefined;
  if (!isPoster) {
    headers.set("Accept-Ranges", "bytes");
    range = parseRange(request.headers.get("range"), asset.bytes);
    headers.set("Content-Length", String(range ? range.end - range.start + 1 : asset.bytes));
    if (range) headers.set("Content-Range", `bytes ${range.start}-${range.end}/${asset.bytes}`);
  }
  const body = Readable.toWeb(await store.read(key, range)) as ReadableStream;
  return new Response(body, { status: range ? 206 : 200, headers });
}

export function parseRange(header: string | null, size: number) {
  const match = header?.match(/^bytes=(\d*)-(\d*)$/);
  if (!match || (!match[1] && !match[2])) return undefined;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  if (start > end) throw new AppError("That part of the file does not exist.", "RANGE", 416);
  return { start, end };
}
