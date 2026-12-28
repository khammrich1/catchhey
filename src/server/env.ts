import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  APP_URL: z.url().default("http://localhost:3000"),
  PUBLISH_MODE: z.enum(["mock", "buffer"]).default("mock"),
  BUFFER_API_KEY: z.string().trim().default(""),
  STORAGE_DRIVER: z.enum(["local", "r2"]).default("local"),
  STORAGE_DIR: z.string().default("./storage"),
  R2_ACCOUNT_ID: z.string().default(""),
  R2_ACCESS_KEY_ID: z.string().default(""),
  R2_SECRET_ACCESS_KEY: z.string().default(""),
  R2_BUCKET: z.string().default(""),
  TOKEN_ENCRYPTION_KEY: z.string().default(""),
});

let cached: z.infer<typeof schema> | undefined;

/** Read on first use, not at import, so `next build` works without a database. */
export function env() {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error(`Check your .env file.\n${z.prettifyError(parsed.error)}`);
  }
  const e = parsed.data;
  if (
    e.STORAGE_DRIVER === "r2" &&
    !(e.R2_ACCOUNT_ID && e.R2_ACCESS_KEY_ID && e.R2_SECRET_ACCESS_KEY && e.R2_BUCKET)
  ) {
    throw new Error("STORAGE_DRIVER is r2, so all four R2_ settings are needed in your .env file.");
  }
  if (e.PUBLISH_MODE === "buffer" && !e.BUFFER_API_KEY) {
    throw new Error("PUBLISH_MODE is buffer, so BUFFER_API_KEY is needed in your .env file.");
  }
  return (cached = e);
}
