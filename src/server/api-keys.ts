import { randomToken, sha256 } from "./crypto";
import { db } from "./db";
import { AppError } from "./errors";

/** Returns the full key. This is the only time it can be read. */
export async function createApiKey(name: string) {
  const key = `gbe_${randomToken()}`;
  await db.apiKey.create({ data: { name, prefix: key.slice(0, 10), keyHash: sha256(key) } });
  return key;
}

export async function requireApiKey(request: Request) {
  const key = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  const found = key ? await db.apiKey.findUnique({ where: { keyHash: sha256(key) } }) : null;
  if (!found || found.revokedAt) {
    throw new AppError("Send a valid API key as: Authorization: Bearer <key>", "UNAUTHORIZED", 401);
  }
  await db.apiKey.update({ where: { id: found.id }, data: { lastUsedAt: new Date() } });
  return found;
}
