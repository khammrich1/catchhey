import type { Platform } from "@/lib/platforms";
import { env } from "../env";
import { MockAdapter } from "./mock";
import type { PlatformAdapter } from "./types";

export type AdapterFactory = (platform: Platform) => PlatformAdapter;

/** Phase 2 adds the real adapters here. Until then PUBLISH_MODE accepts only "mock". */
export const getAdapter: AdapterFactory = (platform) => {
  switch (env().PUBLISH_MODE) {
    case "mock":
      return new MockAdapter(platform);
  }
};
