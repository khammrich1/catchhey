import type { PlatformConnection } from "@/generated/prisma/client";
import type { Platform } from "@/lib/platforms";
import type { Issue, RuleMedia } from "@/lib/rules";

export interface PublishMedia extends RuleMedia {
  id: string;
  storageDriver: string;
  storageKey: string;
}

export interface PublishRequest {
  title: string;
  caption: string;
  media: PublishMedia[];
}

export interface PublishContext {
  /** Null only for the mock adapter. */
  connection: PlatformConnection | null;
  /** Unique per attempt. Pass it to platforms that support idempotent requests. */
  idempotencyKey: string;
  attemptNumber: number;
  signal: AbortSignal;
}

export interface PublishResult {
  externalId: string;
  externalUrl: string;
  /** The platform's reply, kept in the log. Must not contain tokens. */
  response: unknown;
}

export interface PlatformHealth {
  status: "ok" | "needs_reconnect" | "unavailable";
  message: string;
}

export interface RefreshedToken {
  accessToken: string;
  refreshToken?: string;
  expiresAt: Date | null;
}

export interface PlatformAdapter {
  readonly platform: Platform;
  /** True when nothing reaches a real account. */
  readonly isPractice: boolean;
  /** Errors block approval and publishing. Must not call the network. */
  validate(request: PublishRequest): Issue[];
  /**
   * Publishes once and never retries. Throw PublishError when the platform clearly refused.
   * Any other error, including a timeout, is treated as "may have published".
   */
  publish(request: PublishRequest, context: PublishContext): Promise<PublishResult>;
  refreshToken(connection: PlatformConnection): Promise<RefreshedToken>;
  getHealth(connection: PlatformConnection | null): Promise<PlatformHealth>;
}

/** The platform definitely did not publish the post. */
export class PublishError extends Error {
  constructor(
    readonly code: string,
    message: string,
    /** The platform's error reply, kept in the log. Must not contain tokens. */
    readonly payload?: unknown,
  ) {
    super(message);
    this.name = "PublishError";
  }
}
