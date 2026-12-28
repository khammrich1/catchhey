import "server-only";
import { db } from "./db";

/** The worker checks in every 15 seconds, so a minute of silence means it has stopped. */
export async function isWorkerRunning() {
  const beat = await db.workerHeartbeat.findUnique({ where: { id: 1 } });
  return beat !== null && Date.now() - beat.seenAt.getTime() < 60_000;
}
