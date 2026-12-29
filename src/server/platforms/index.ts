import type { Platform } from "@/lib/platforms";
import { env } from "../env";
import { BufferAdapter } from "./buffer";
import { bufferClient } from "./buffer-client";
import { MockAdapter } from "./mock";
import type { PlatformAdapter } from "./types";

export type AdapterFactory = (platform: Platform) => PlatformAdapter;

/** In practice mode nothing is sent anywhere. */
export const isPracticeMode = () => env().PUBLISH_MODE === "mock";

export const getAdapter: AdapterFactory = (platform) => {
  switch (env().PUBLISH_MODE) {
    case "mock":
      return new MockAdapter(platform);
    case "buffer":
      return new BufferAdapter(platform, bufferClient());
  }
};
