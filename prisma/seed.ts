import "dotenv/config";
import type { Platform } from "@/generated/prisma/client";
import { hashPassword, verifyPassword } from "@/server/crypto";
import { db } from "@/server/db";

// Safe to run again: brands are only added when missing, so your edits in the app are kept.

interface PlatformSeed {
  handle?: string;
  hashtags?: string[];
  landingUrl?: string;
  dailyCap: number;
  minGapMinutes: number;
}

/** Cautious starting limits for new accounts. Change them per brand in the app. */
const LIMITS: Record<Platform, { dailyCap: number; minGapMinutes: number }> = {
  INSTAGRAM: { dailyCap: 1, minGapMinutes: 0 },
  YOUTUBE: { dailyCap: 1, minGapMinutes: 0 },
  X: { dailyCap: 3, minGapMinutes: 120 },
  TIKTOK: { dailyCap: 1, minGapMinutes: 0 },
};

/** Colors, fonts, wording and handles below are from airlock.tv. Hashtags are a starting guess. */
const AIRLOCK = {
  slug: "airlock",
  name: "Airlock",
  description:
    "Call-in show software for streamers: a real phone number, screened callers, a safety delay and a DUMP button.",
  website: "https://airlock.tv",
  primaryColor: "#b86e00",
  secondaryColor: "#141a26",
  accentColor: "#c4202c",
  headingFont: "Big Shoulders Display",
  bodyFont: "Public Sans",
};

const AIRLOCK_PLATFORMS: Record<Platform, Partial<PlatformSeed>> = {
  INSTAGRAM: { landingUrl: "airlock.tv/i", hashtags: ["#streamer", "#livestream", "#callinshow", "#obs"] },
  YOUTUBE: { landingUrl: "https://airlock.tv/y", handle: "@Airlock_tv", hashtags: ["#streaming", "#obs", "#shorts"] },
  X: { landingUrl: "https://airlock.tv/x", handle: "@Airlocktv", hashtags: [] },
  TIKTOK: { landingUrl: "airlock.tv/t", hashtags: ["#streamer", "#livestream", "#obs"] },
};

const PLACEHOLDERS = [
  { slug: "before-we-meet", name: "Before We Meet" },
  { slug: "ownerit", name: "OwnerIT" },
  { slug: "kyles-tile", name: "Kyle's Tile" },
  { slug: "beer-pirate-trades", name: "Beer Pirate Trades" },
];

async function seedOwner() {
  const email = process.env.OWNER_EMAIL?.trim().toLowerCase();
  const password = process.env.OWNER_PASSWORD ?? "";
  if (!email || !email.includes("@")) throw new Error("Set OWNER_EMAIL in your .env file.");
  if (password.length < 12) throw new Error("Set OWNER_PASSWORD in your .env file. It needs at least 12 characters.");

  const existing = await db.user.findFirst();
  if (existing?.email === email && (await verifyPassword(password, existing.passwordHash))) return;
  const passwordHash = await hashPassword(password);
  if (!existing) {
    await db.user.create({ data: { email, passwordHash } });
    return;
  }
  // The .env file is how the owner resets the login. Signs out every device.
  await db.user.update({
    where: { id: existing.id },
    data: { email, passwordHash, sessions: { deleteMany: {} } },
  });
  console.log("Owner login updated from .env.");
}

const platformRows = (overrides: Partial<Record<Platform, Partial<PlatformSeed>>> = {}) =>
  (Object.keys(LIMITS) as Platform[]).map((platform) => ({ platform, ...LIMITS[platform], ...overrides[platform] }));

async function main() {
  await seedOwner();
  await db.brand.upsert({
    where: { slug: AIRLOCK.slug },
    update: {},
    create: { ...AIRLOCK, platforms: { create: platformRows(AIRLOCK_PLATFORMS) } },
  });
  for (const [index, brand] of PLACEHOLDERS.entries()) {
    await db.brand.upsert({
      where: { slug: brand.slug },
      update: {},
      create: { ...brand, isPlaceholder: true, sortOrder: index + 1, platforms: { create: platformRows() } },
    });
  }
  console.log("Owner login and brands are ready.");
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
