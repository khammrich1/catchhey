import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";

export const directory = mkdtempSync(path.join(tmpdir(), "gbe-test-media-"));

export function makeVideo(name: string, options: { size?: string; seconds?: number; rotate?: number } = {}) {
  const { size = "360x640", seconds = 4, rotate } = options;
  const file = path.join(directory, name);
  const plain = rotate ? path.join(directory, `plain-${name}`) : file;
  execFileSync("ffmpeg", [
    "-v", "error", "-y", "-f", "lavfi", "-i", `color=c=blue:s=${size}:r=30:d=${seconds}`,
    "-f", "lavfi", "-i", `sine=d=${seconds}`, "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-shortest", plain,
  ]);
  if (rotate) {
    execFileSync("ffmpeg", ["-v", "error", "-y", "-display_rotation", String(rotate), "-i", plain, "-c", "copy", file]);
  }
  return file;
}

export async function makeImage(name: string, width = 1080, height = 1080) {
  const file = path.join(directory, name);
  await sharp({ create: { width, height, channels: 3, background: "#b86e00" } }).toFile(file);
  return file;
}
