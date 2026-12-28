import { execFile } from "node:child_process";
import { promisify } from "node:util";
import sharp from "sharp";
import type { RuleMedia } from "@/lib/rules";
import { MAX_IMAGE_BYTES, MAX_VIDEO_BYTES } from "@/lib/rules";
import { AppError } from "../errors";

const run = promisify(execFile);

export interface Inspected extends RuleMedia {
  extension: string;
}

const IMAGE_TYPES: Record<string, { mimeType: string; extension: string }> = {
  png: { mimeType: "image/png", extension: "png" },
  jpeg: { mimeType: "image/jpeg", extension: "jpg" },
  webp: { mimeType: "image/webp", extension: "webp" },
};

/** Works out what a file really is from its contents. The name and claimed type are ignored. */
export async function inspectFile(path: string, bytes: number): Promise<Inspected> {
  const image = await inspectImage(path);
  if (image) {
    if (bytes > MAX_IMAGE_BYTES) throw new AppError("Images can be up to 20 MB.", "TOO_LARGE", 413);
    return { ...image, bytes };
  }
  if (bytes > MAX_VIDEO_BYTES) throw new AppError("Videos can be up to 250 MB.", "TOO_LARGE", 413);
  return { ...(await inspectVideo(path)), bytes };
}

async function inspectImage(path: string): Promise<Omit<Inspected, "bytes"> | null> {
  let metadata;
  try {
    metadata = await sharp(path).metadata();
  } catch {
    return null;
  }
  const type = IMAGE_TYPES[metadata.format];
  if (!type) return null;
  if ((metadata.pages ?? 1) > 1) throw new AppError("Animated images are not supported. Upload a video instead.");
  try {
    // Decodes the whole image, so a truncated file is caught here and not when it publishes.
    await sharp(path, { failOn: "truncated" }).stats();
  } catch {
    throw new AppError("This image is damaged or incomplete. Export it again and re-upload.");
  }
  // EXIF orientations 5 to 8 are turned on their side.
  const sideways = (metadata.orientation ?? 1) >= 5;
  return {
    kind: "IMAGE",
    ...type,
    width: sideways ? metadata.height : metadata.width,
    height: sideways ? metadata.width : metadata.height,
    durationMs: null,
    videoCodec: null,
    audioCodec: null,
    fps: null,
  };
}

interface ProbeStream {
  codec_type: string;
  codec_name?: string;
  width?: number;
  height?: number;
  avg_frame_rate?: string;
  side_data_list?: { rotation?: number }[];
  disposition?: { attached_pic?: number };
}

async function inspectVideo(path: string): Promise<Omit<Inspected, "bytes">> {
  const unsupported = new AppError("Upload an MP4 or MOV video, or a PNG, JPG or WebP image.", "UNSUPPORTED_MEDIA", 415);
  let probe: {
    streams: ProbeStream[];
    format: { duration?: string; tags?: { major_brand?: string } };
  };
  try {
    // Forcing the MP4/MOV reader stops playlist formats that could make ffprobe open other files.
    const { stdout } = await run(
      "ffprobe",
      ["-v", "error", "-protocol_whitelist", "file", "-f", "mov", "-show_format", "-show_streams", "-of", "json", path],
      { timeout: 30_000, maxBuffer: 4 * 1024 * 1024 },
    );
    probe = JSON.parse(stdout);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new Error("ffprobe is not installed. Install FFmpeg on the server.", { cause: error });
    }
    throw unsupported;
  }

  const video = probe.streams.find((s) => s.codec_type === "video" && !s.disposition?.attached_pic);
  const audio = probe.streams.find((s) => s.codec_type === "audio");
  const seconds = Number(probe.format.duration);
  if (!video?.width || !video.height || !(seconds > 0)) throw unsupported;

  // Phones record sideways and store a rotation, so swap to the shape people see.
  const rotation = Math.abs(video.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? 0);
  const sideways = rotation % 180 === 90;
  const [frames, per] = (video.avg_frame_rate ?? "").split("/").map(Number);
  const isMov = probe.format.tags?.major_brand?.trim() === "qt";
  return {
    kind: "VIDEO",
    mimeType: isMov ? "video/quicktime" : "video/mp4",
    extension: isMov ? "mov" : "mp4",
    width: sideways ? video.height : video.width,
    height: sideways ? video.width : video.height,
    durationMs: Math.round(seconds * 1000),
    videoCodec: video.codec_name ?? null,
    audioCodec: audio?.codec_name ?? null,
    fps: frames && per ? Math.round((frames / per) * 100) / 100 : null,
  };
}

/** Saves a preview frame. Returns false if the video cannot be decoded. */
export async function writePoster(videoPath: string, posterPath: string, durationMs: number) {
  const at = Math.min(1, durationMs / 2000).toFixed(2);
  try {
    await run(
      "ffmpeg",
      [
        "-v", "error", "-protocol_whitelist", "file", "-f", "mov", "-ss", at, "-i", videoPath,
        "-frames:v", "1", "-vf", "scale='min(720,iw)':-2", "-q:v", "4", "-y", posterPath,
      ],
      { timeout: 60_000 },
    );
    return true;
  } catch {
    return false;
  }
}
