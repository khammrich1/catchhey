import type { Platform } from "./platforms";

export interface ConflictView {
  platform: Platform;
  message: string;
  nextOpen: string | null;
}

export type ActionResult<T = void> =
  | { ok: true; data: T }
  | { ok: false; message: string; conflicts?: ConflictView[] };
