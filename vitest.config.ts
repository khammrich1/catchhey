import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    globalSetup: "tests/global-setup.ts",
    setupFiles: "tests/setup.ts",
    // Every test file uses the same database, so files run one after another.
    fileParallelism: false,
  },
});
