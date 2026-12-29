import os from "node:os";
import path from "node:path";

export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgresql://gbe:gbe@localhost:5432/gbe_social_test";

// Tests empty every table, so refuse anything that does not look like a test database.
if (!new URL(TEST_DATABASE_URL).pathname.endsWith("_test")) {
  throw new Error("TEST_DATABASE_URL must point at a database whose name ends in _test.");
}

export const testEnv = {
  DATABASE_URL: TEST_DATABASE_URL,
  STORAGE_DRIVER: "local",
  STORAGE_DIR: path.join(os.tmpdir(), "gbe-social-test-storage"),
  PUBLISH_MODE: "mock",
  APP_URL: "http://localhost:3000",
  TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
};
