import { Platform } from "@/generated/prisma/enums";

export { Platform };

/** Order used everywhere platforms are listed. */
export const PLATFORMS = [Platform.INSTAGRAM, Platform.YOUTUBE, Platform.X, Platform.TIKTOK] as const;

export const PLATFORM_NAMES: Record<Platform, string> = {
  INSTAGRAM: "Instagram",
  YOUTUBE: "YouTube",
  X: "X",
  TIKTOK: "TikTok",
};
