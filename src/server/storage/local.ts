import { createReadStream } from "node:fs";
import { copyFile, mkdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import type { Storage } from "./index";

export class LocalStorage implements Storage {
  readonly driver = "local" as const;
  private readonly root: string;

  constructor(directory: string) {
    this.root = path.resolve(/* turbopackIgnore: true */ directory);
  }

  private resolve(key: string) {
    const full = path.resolve(this.root, key);
    if (!full.startsWith(this.root + path.sep)) throw new Error("Storage key is outside the storage folder.");
    return full;
  }

  async put(key: string, sourcePath: string) {
    const target = this.resolve(key);
    await mkdir(path.dirname(target), { recursive: true });
    // Copy then rename, so a half-written file is never visible under its final name.
    await copyFile(sourcePath, `${target}.partial`);
    await rename(`${target}.partial`, target);
  }

  async read(key: string, range?: { start: number; end: number }) {
    return createReadStream(this.resolve(key), range);
  }

  async delete(key: string) {
    await rm(this.resolve(key), { force: true });
  }

  async directUrl() {
    return null;
  }
}
