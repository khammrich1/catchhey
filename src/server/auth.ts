import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { randomToken, sha256, verifyPassword } from "./crypto";
import { db } from "./db";
import { env } from "./env";
import { AppError } from "./errors";

const COOKIE = "gbe_session";
const SESSION_DAYS = 30;

export const getOwner = cache(async () => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const session = await db.session.findUnique({
    where: { tokenHash: sha256(token) },
    include: { user: { select: { id: true, email: true } } },
  });
  return session && session.expiresAt > new Date() ? session.user : null;
});

/** For pages: sends signed-out visitors to the login page. */
export async function requireOwner() {
  return (await getOwner()) ?? redirect("/login");
}

/** For API routes used by the app's own pages. */
export async function requireOwnerApi(request: Request) {
  const owner = await getOwner();
  if (!owner) throw new AppError("Sign in first.", "UNAUTHORIZED", 401);
  // The cookie is SameSite=Lax, and this also refuses writes sent from another site's page.
  if (request.method !== "GET" && request.headers.get("sec-fetch-site") !== "same-origin") {
    const origin = request.headers.get("origin");
    if (!origin || new URL(origin).host !== request.headers.get("host")) {
      throw new AppError("This request came from another site.", "FORBIDDEN", 403);
    }
  }
  return owner;
}

// Checking a password is slow on purpose. One at a time, with a short queue, limits guessing
// and stops a flood of login attempts from using up memory.
let checking: Promise<unknown> = Promise.resolve();
let waiting = 0;

export async function signIn(email: string, password: string) {
  if (waiting >= 5) throw new AppError("Too many sign-in attempts. Wait a few seconds and try again.");
  waiting++;
  const attempt = checking.then(async () => {
    const user = await db.user.findUnique({ where: { email: email.trim().toLowerCase() } });
    return user && (await verifyPassword(password, user.passwordHash)) ? user : null;
  });
  checking = attempt.catch(() => undefined);
  const user = await attempt.finally(() => waiting--);
  if (!user) throw new AppError("That email and password don't match.");

  const token = randomToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  await db.session.create({ data: { tokenHash: sha256(token), userId: user.id, expiresAt } });
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: env().APP_URL.startsWith("https://"),
    path: "/",
    expires: expiresAt,
  });
}

export async function signOut() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await db.session.deleteMany({ where: { tokenHash: sha256(token) } });
  jar.delete(COOKIE);
}
