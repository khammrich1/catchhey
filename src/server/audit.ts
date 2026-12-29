import type { Actor, Prisma } from "@/generated/prisma/client";
import type { Tx } from "./db";

export function audit(
  tx: Tx,
  event: { actor: Actor; action: string; postId?: string; targetId?: string; detail?: Prisma.InputJsonObject },
) {
  return tx.auditEvent.create({ data: event });
}
