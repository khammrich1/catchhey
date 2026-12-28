import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import busboy from "busboy";
import type { Actor } from "@/generated/prisma/client";
import { MAX_VIDEO_BYTES } from "@/lib/rules";
import { db } from "../db";
import { AppError } from "../errors";
import { storage } from "../storage";
import { inspectFile, writePoster } from "./inspect";

/** Handles a multipart upload with one "file" field. Streams to disk, so big videos use little memory. */
export async function receiveUpload(request: Request, uploadedBy: Actor) {
  const type = request.headers.get("content-type") ?? "";
  if (!type.startsWith("multipart/form-data") || !request.body) {
    throw new AppError('Send the file as multipart/form-data in a field named "file".');
  }
  const directory = await mkdtemp(path.join(tmpdir(), "gbe-upload-"));
  try {
    const received = await receiveFile(request, type, path.join(directory, "upload"));
    return await saveMedia(received.path, received.name, uploadedBy);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function receiveFile(request: Request, contentType: string, destination: string) {
  let name: string | undefined;
  let write: Promise<void> | undefined;
  let tooLarge = false;

  let parser: busboy.Busboy;
  try {
    parser = busboy({
      headers: { "content-type": contentType },
      defParamCharset: "utf8",
      limits: { files: 1, fields: 0, fileSize: MAX_VIDEO_BYTES + 1 },
    });
  } catch {
    throw new AppError("The upload is not valid multipart/form-data.");
  }
  parser.on("file", (field, stream, info) => {
    if (field !== "file") return void stream.resume();
    name = path.basename(info.filename || "upload").slice(0, 200);
    stream.on("limit", () => (tooLarge = true));
    write = pipeline(stream, createWriteStream(destination));
    write.catch(() => undefined); // Awaited below. This avoids an unhandled rejection first.
  });

  try {
    await pipeline(Readable.fromWeb(request.body as Parameters<typeof Readable.fromWeb>[0]), parser);
    await write;
  } catch {
    throw new AppError("The upload was cut off. Try again.");
  }
  if (tooLarge) throw new AppError("Videos can be up to 250 MB.", "TOO_LARGE", 413);
  if (!name) throw new AppError('No file was sent. Use a field named "file".');
  return { path: destination, name };
}

/** Checks a file on disk, stores it and records it. */
export async function saveMedia(filePath: string, originalName: string, uploadedBy: Actor) {
  const { size } = await stat(filePath);
  if (size === 0) throw new AppError("That file is empty.");
  const { extension, ...found } = await inspectFile(filePath, size);

  const id = randomUUID();
  const store = storage();
  const storageKey = `media/${id}.${extension}`;
  let posterKey: string | null = null;

  if (found.kind === "VIDEO") {
    const posterPath = `${filePath}-poster.jpg`;
    if (!(await writePoster(filePath, posterPath, found.durationMs ?? 0))) {
      throw new AppError("This video is damaged or can't be decoded. Export it again and re-upload.");
    }
    posterKey = `media/${id}-poster.jpg`;
    await store.put(posterKey, posterPath, "image/jpeg");
  }
  await store.put(storageKey, filePath, found.mimeType);

  return db.mediaAsset.create({
    data: {
      id,
      ...found,
      originalName,
      sha256: await hashFile(filePath),
      storageDriver: store.driver,
      storageKey,
      posterKey,
      uploadedBy,
    },
  });
}

async function hashFile(filePath: string) {
  const hash = createHash("sha256");
  await pipeline(createReadStream(filePath), hash);
  return hash.digest("hex");
}
