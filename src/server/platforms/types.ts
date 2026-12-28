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

/** The account a brand publishes to on one platform, with its per-account settings. */
export interface PublishAccount {
  channelId: string;
  organizationId: string;
  youtubeCategoryId: string;
  tiktokPromotional: boolean;
}

export interface PublishContext {
  /** Null when the brand has no account connected, which only practice mode allows. */
  account: PublishAccount | null;
  /** Unique per attempt. Pass it to platforms that support idempotent requests. */
  idempotencyKey: string;
  attemptNumber: number;
  signal: AbortSignal;
  /**
   * Saves the service's own id for the post as soon as it has one, before the result is known.
   * If the worker stops after this, the id is how the result is found later.
   */
  onAccepted(externalId: string): Promise<void>;
}

export interface PublishResult {
  externalId: string;
  /** Null when the service published the post but gave no link. */
  externalUrl: string | null;
  /** The platform's reply, kept in the log. Must not contain tokens. */
  response: unknown;
}

export interface PlatformHealth {
  status: "ok" | "needs_reconnect" | "unavailable";
  message: string;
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
  /**
   * Looks up a post the service accepted earlier. Null means still in progress.
   * Throws PublishError if it failed.
   */
  lookup(externalId: string, signal: AbortSignal): Promise<PublishResult | null>;
  /** Renews the login, for services whose logins expire. */
  refreshToken(account: PublishAccount): Promise<void>;
  getHealth(account: PublishAccount | null): Promise<PlatformHealth>;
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
