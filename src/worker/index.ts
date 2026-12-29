import cron from "node-cron";
import { db } from "@/server/db";
import { env } from "@/server/env";
import { publishDue, recoverStale } from "@/server/publisher";

async function beat() {
  const seenAt = new Date();
  await db.workerHeartbeat.upsert({ where: { id: 1 }, create: { id: 1, seenAt }, update: { seenAt } });
}

let current: Promise<void> | null = null;

async function tick() {
  try {
    await recoverStale();
    const handled = await publishDue();
    if (handled > 0) console.log(`${new Date().toISOString()} handled ${handled} post(s)`);
  } catch (error) {
    console.error("Worker run failed. Trying again in 15 seconds.", error);
  }
}

console.log(`Worker started. Publish mode: ${env().PUBLISH_MODE}`);

// Separate from publishing, so a long video upload does not look like a stopped worker.
const heartbeat = cron.schedule("*/15 * * * * *", () => beat().catch((error) => console.error("Heartbeat failed", error)));
const job = cron.schedule("*/15 * * * * *", () => {
  current ??= tick().finally(() => (current = null));
});

async function stop() {
  await job.stop();
  await heartbeat.stop();
  // Let a publish in progress finish, so its result is recorded.
  await current;
  await db.$disconnect();
  process.exit(0);
}
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
