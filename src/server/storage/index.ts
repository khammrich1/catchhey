import type { Readable } from "node:stream";
import { env } from "../env";
import { LocalStorage } from "./local";
import { R2Storage } from "./r2";


export interface Storage {
  readonly driver: "local" | "r2";
  put(key: string, sourcePath: string, contentType: string): Promise<void>;
  /** Reads a file, or part of one when a byte range is given (end is inclusive). */
  read(key: string, range?: { start: number; end: number }): Promise<Readable>;
  delete(key: string): Promise<void>;
  /** A short-lived direct link, when the driver has one. Otherwise the app streams the file. */
  directUrl(key: string): Promise<string | null>;
}

let local: LocalStorage | undefined;
let r2: R2Storage | undefined;

/** Files remember where they were stored, so switching to R2 keeps old uploads readable. */
export function storage(driver: string = env().STORAGE_DRIVER): Storage {
  return driver === "r2" ? (r2 ??= new R2Storage()) : (local ??= new LocalStorage(env().STORAGE_DIR));
}
