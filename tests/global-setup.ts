import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { testEnv } from "./test-env";

export default function setup() {
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    env: { ...process.env, ...testEnv },
    stdio: "pipe",
    shell: process.platform === "win32",
  });
  return () => rmSync(testEnv.STORAGE_DIR, { recursive: true, force: true });
}
