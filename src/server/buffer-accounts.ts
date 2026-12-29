import "server-only";
import { PLATFORMS, type Platform } from "@/lib/platforms";
import { env } from "./env";
import { cachedChannels, channelProblem, serviceFor } from "./platforms/buffer-client";

export interface BufferAccounts {
  hasKey: boolean;
  /** Why the list could not be loaded, in words for the owner. */
  error: string | null;
  accounts: { id: string; platform: Platform; name: string; problem: string | null }[];
}

/** Accounts connected in Buffer. Pages still load when Buffer is down or no key is set. */
export async function bufferAccounts(): Promise<BufferAccounts> {
  if (!env().BUFFER_API_KEY) {
    return { hasKey: false, error: "Add your Buffer key first. The steps are in the README.", accounts: [] };
  }
  try {
    const accounts = (await cachedChannels()).map((channel) => {
      const platform = PLATFORMS.find((p) => serviceFor(p) === channel.service)!;
      return {
        id: channel.id,
        platform,
        name: channel.displayName ?? channel.name,
        problem: channelProblem(channel, platform),
      };
    });
    return { hasKey: true, error: null, accounts };
  } catch (error) {
    return { hasKey: true, error: `Could not load your Buffer accounts. ${(error as Error).message}`, accounts: [] };
  }
}
