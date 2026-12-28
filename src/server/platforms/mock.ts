import { setTimeout as wait } from "node:timers/promises";
import type { Platform } from "@/lib/platforms";
import { checkPost } from "@/lib/rules";
import { PublishError, type PlatformAdapter, type PublishContext, type PublishRequest, type PublishResult } from "./types";

/**
 * Practice publishing. Applies the platform's real rules but sends nothing anywhere.
 * Put one of these in a caption to try the failure paths:
 *   [mock:fail]       refused every time
 *   [mock:fail-once]  refused the first time, then works on retry
 *   [mock:timeout]    no clear answer, as when a connection drops mid-publish
 */
export class MockAdapter implements PlatformAdapter {
  readonly isPractice = true;
  constructor(readonly platform: Platform) {}

  validate(request: PublishRequest) {
    return checkPost(this.platform, request);
  }

  async publish({ caption }: PublishRequest, context: PublishContext): Promise<PublishResult> {
    await wait(50, undefined, { signal: context.signal });
    if (caption.includes("[mock:timeout]")) throw new Error("Practice timeout: no reply from the platform.");
    if (caption.includes("[mock:fail]") || (caption.includes("[mock:fail-once]") && context.attemptNumber === 1)) {
      throw new PublishError("MOCK_REFUSED", "Practice failure: the platform refused this post.", {
        error: { code: 190, message: "Simulated platform error" },
      });
    }
    const externalId = `mock_${context.idempotencyKey}`;
    return {
      externalId,
      externalUrl: `https://practice.invalid/${this.platform.toLowerCase()}/${externalId}`,
      response: { practice: true, id: externalId },
    };
  }

  async refreshToken(): Promise<never> {
    throw new Error("Practice accounts have no login to refresh.");
  }

  async getHealth() {
    return { status: "ok" as const, message: "Practice mode. Nothing is sent to a real account." };
  }
}
