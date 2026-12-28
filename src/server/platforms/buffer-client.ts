import type { Readable } from "node:stream";
import { Platform } from "@/lib/platforms";
import { env } from "../env";

/**
 * Small client for Buffer's API. Checked December 2026 against
 * https://developers.buffer.com/reference.html and
 * https://developers.buffer.com/guides/hosting-media.html
 */

const SERVICES: Record<Platform, string> = {
  INSTAGRAM: "instagram",
  YOUTUBE: "youtube",
  X: "twitter",
  TIKTOK: "tiktok",
};

/** Buffer takes up to 100 MB in one request, so larger files go in parts. */
const PART_BYTES = 32 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 30_000;
const PART_TIMEOUT_MS = 5 * 60_000;

export interface BufferChannel {
  id: string;
  organizationId: string;
  name: string;
  displayName: string | null;
  service: string;
  type: string;
  isDisconnected: boolean;
  isLocked: boolean;
  isQueuePaused: boolean;
}

export interface BufferPost {
  id: string;
  text: string;
  status: "draft" | "error" | "needs_approval" | "scheduled" | "sending" | "sent";
  externalLink: string | null;
  sentAt: string | null;
  error: { message: string } | null;
}

export type CreatePostResult =
  | { __typename: "PostActionSuccess"; post: BufferPost }
  | { __typename: string; message: string; post?: undefined };

/** Buffer answered, and the answer was an error. */
export class BufferError extends Error {
  constructor(
    message: string,
    readonly code: string,
    /** True when Buffer certainly did nothing with the request. */
    readonly refused: boolean,
    readonly payload?: unknown,
  ) {
    super(message);
    this.name = "BufferError";
  }
}

/** Codes that mean the request was turned away before it ran. */
const REFUSED_CODES = new Set([
  "UNAUTHORIZED",
  "FORBIDDEN",
  "NOT_FOUND",
  "RATE_LIMIT_EXCEEDED",
  "GRAPHQL_PARSE_FAILED",
  "GRAPHQL_VALIDATION_FAILED",
  "BAD_USER_INPUT",
]);

const CHANNEL_FIELDS = "id organizationId name displayName service type isDisconnected isLocked isQueuePaused";
const POST_FIELDS = "id text status externalLink sentAt error { message }";

export class BufferClient {
  constructor(
    private readonly apiKey: string,
    private readonly apiUrl = "https://api.buffer.com",
    private readonly uploadUrl = "https://uploads.buffer.com/uploads",
  ) {}

  private async query<T>(query: string, variables: object, signal?: AbortSignal): Promise<T> {
    const response = await fetch(this.apiUrl, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables }),
      signal: withTimeout(REQUEST_TIMEOUT_MS, signal),
    });
    const text = await response.text();
    let body: { data?: T | null; errors?: { message: string; extensions?: { code?: string } }[] };
    try {
      body = JSON.parse(text);
    } catch {
      throw httpError(response, text);
    }
    const error = body.errors?.[0];
    if (error) {
      const code = error.extensions?.code ?? "UNKNOWN";
      const refused = REFUSED_CODES.has(code) || isRefusal(response.status);
      throw new BufferError(explain(code, error.message), code, refused, body.errors);
    }
    if (!response.ok || !body.data) throw httpError(response, text);
    return body.data;
  }

  /** Every account connected to Buffer that this app can post to. */
  async listChannels(): Promise<BufferChannel[]> {
    const { account } = await this.query<{ account: { organizations: { id: string }[] } }>(
      "query { account { organizations { id } } }",
      {},
    );
    const lists = await Promise.all(
      account.organizations.map(({ id }) =>
        this.query<{ channels: BufferChannel[] }>(
          `query ($input: ChannelsInput!) { channels(input: $input) { ${CHANNEL_FIELDS} } }`,
          { input: { organizationId: id } },
        ),
      ),
    );
    return lists.flatMap((list) => list.channels).filter((c) => Object.values(SERVICES).includes(c.service));
  }

  async getChannel(id: string, signal?: AbortSignal) {
    const { channel } = await this.query<{ channel: BufferChannel }>(
      `query ($input: ChannelInput!) { channel(input: $input) { ${CHANNEL_FIELDS} } }`,
      { input: { id } },
      signal,
    );
    return channel;
  }

  async createPost(input: object, signal?: AbortSignal) {
    const { createPost } = await this.query<{ createPost: CreatePostResult }>(
      `mutation ($input: CreatePostInput!) {
        createPost(input: $input) {
          __typename
          ... on PostActionSuccess { post { ${POST_FIELDS} } }
          ... on MutationError { message }
        }
      }`,
      { input },
      signal,
    );
    return createPost;
  }

  async getPost(id: string, signal?: AbortSignal) {
    const { post } = await this.query<{ post: BufferPost }>(
      `query ($input: PostInput!) { post(input: $input) { ${POST_FIELDS} } }`,
      { input: { id } },
      signal,
    );
    return post;
  }

  /** Posts created on one channel since a time. */
  async recentPosts(channel: { id: string; organizationId: string }, since: Date, signal?: AbortSignal) {
    const { posts } = await this.query<{ posts: { edges: { node: BufferPost }[] | null } }>(
      `query ($input: PostsInput!) { posts(first: 50, input: $input) { edges { node { ${POST_FIELDS} } } } }`,
      {
        input: {
          organizationId: channel.organizationId,
          filter: { channelIds: [channel.id], createdAt: { start: since.toISOString() } },
        },
      },
      signal,
    );
    return (posts.edges ?? []).map((edge) => edge.node);
  }

  /**
   * Uploads a file with the tus protocol and returns its Buffer asset id.
   * `read` gives one part of the file; `end` is inclusive.
   */
  async uploadFile(
    file: {
      name: string;
      bytes: number;
      organizationId: string;
      read: (range: { start: number; end: number }) => Promise<Buffer>;
    },
    signal?: AbortSignal,
  ): Promise<string> {
    const encode = (value: string) => Buffer.from(value).toString("base64");
    let url = this.uploadUrl;
    let offset = 0;
    while (true) {
      const start = offset;
      const part = await file.read({ start, end: Math.min(start + PART_BYTES, file.bytes) - 1 });
      const response = await fetch(url, {
        method: start === 0 ? "POST" : "PATCH",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Tus-Resumable": "1.0.0",
          "Content-Type": "application/offset+octet-stream",
          ...(start === 0
            ? {
                "Upload-Length": String(file.bytes),
                "Upload-Metadata": `filename ${encode(file.name)},organizationId ${encode(file.organizationId)}`,
              }
            : { "Upload-Offset": String(start) }),
        },
        body: new Uint8Array(part),
        signal: withTimeout(PART_TIMEOUT_MS, signal),
      });
      const text = await response.text();
      if (!response.ok) throw httpError(response, text);

      offset = start + part.length;
      if (offset >= file.bytes) {
        const asset = JSON.parse(text) as { id?: string; status?: string };
        if (!asset.id || asset.status !== "ready") {
          throw new BufferError("Buffer could not read this file.", "UPLOAD_NOT_READY", true, asset);
        }
        return asset.id;
      }
      if (start === 0) {
        const location = response.headers.get("location");
        if (!location) throw new BufferError("Buffer did not say where to send the rest of the file.", "UPLOAD", true);
        url = new URL(location, this.uploadUrl).href;
        // The key goes with every part, so never follow the upload to another site.
        if (new URL(url).origin !== new URL(this.uploadUrl).origin) {
          throw new BufferError("Buffer sent the upload to an unexpected address.", "UPLOAD", true);
        }
      }
    }
  }
}

const withTimeout = (ms: number, signal?: AbortSignal) =>
  signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms);

/** A 4xx means the request was turned away. A 5xx can come after the work was done. */
const isRefusal = (status: number) => status >= 400 && status < 500 && status !== 408;

function httpError(response: Response, text: string) {
  const code = response.status === 401 ? "UNAUTHORIZED" : response.status === 429 ? "RATE_LIMIT_EXCEEDED" : `HTTP_${response.status}`;
  const scope = response.status === 403 && text.includes("insufficient_scope");
  const message = scope
    ? "Your Buffer key can't upload media. Make a new key with every permission selected."
    : `Buffer answered with an error (${response.status}).`;
  return new BufferError(explain(code, message), code, isRefusal(response.status), text.slice(0, 2000));
}

function explain(code: string, message: string) {
  if (code === "UNAUTHORIZED") return "Buffer did not accept the key. Check BUFFER_API_KEY in your .env file.";
  if (code === "RATE_LIMIT_EXCEEDED") return "You have reached your Buffer plan's request limit. Try again later.";
  return message;
}

export async function readAll(stream: Readable) {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

export const serviceFor = (platform: Platform) => SERVICES[platform];

let client: BufferClient | undefined;
export function bufferClient() {
  const key = env().BUFFER_API_KEY;
  if (!key) throw new BufferError("Add BUFFER_API_KEY to your .env file.", "NO_KEY", true);
  return (client ??= new BufferClient(key));
}

// Buffer's free plan allows about 1,000 requests per account a month, so pages share one lookup.
const CACHE_MS = 5 * 60_000;
let channels: { at: number; list: Promise<BufferChannel[]> } | undefined;

export function cachedChannels(fresh = false) {
  if (fresh || !channels || Date.now() - channels.at > CACHE_MS) {
    const list = bufferClient().listChannels();
    channels = { at: Date.now(), list };
    list.catch(() => (channels = undefined));
  }
  return channels.list;
}

/** Why this app cannot publish to a channel, or null if it can. */
export function channelProblem(channel: BufferChannel, platform: Platform) {
  if (channel.service !== serviceFor(platform)) return "This Buffer account is for a different platform.";
  if (channel.isDisconnected) return "Buffer has lost its login for this account. Reconnect it in Buffer.";
  if (channel.isLocked) return "Your Buffer plan has locked this account.";
  if (platform === Platform.INSTAGRAM && channel.type === "profile") {
    return "This is a personal Instagram account. Switch it to a free Professional account in Instagram, then reconnect it in Buffer.";
  }
  return null;
}
