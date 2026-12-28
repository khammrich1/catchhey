import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { buildSchema, graphql } from "graphql";
import { readAll } from "@/server/platforms/buffer-client";

const schema = buildSchema(readFileSync(path.join(import.meta.dirname, "buffer-schema.graphql"), "utf8"));

/** Stands in for Buffer. Requests must match Buffer's published schema or they fail as they would there. */
export class FakeBuffer {
  posts: { id: string; input: Record<string, unknown>; status: string; externalLink: string | null; error: { message: string } | null }[] = [];
  uploads: { name: string; organizationId: string; body: Buffer; parts: number }[] = [];
  channel = {
    id: "chan-1", organizationId: "org-1", name: "airlock", displayName: "Airlock", service: "twitter", type: "profile",
    isDisconnected: false, isLocked: false, isQueuePaused: false,
  };
  /** Status each post moves to the first time it is asked about. */
  outcome: "sent" | "error" | "sending" = "sent";
  createReply: "ok" | "invalid" | "unexpected" | "drop-after-saving" | "drop-before-saving" | "rate-limit" = "ok";
  uploadStatus = 200;
  requests = 0;
  url = "";
  private server = createServer((req, res) => {
    this.handle(req).then(
      (reply) => {
        if (!reply) return void req.socket.destroy();
        res.writeHead(reply.status, reply.headers).end(reply.body);
      },
      (error) => res.writeHead(500).end(String(error)),
    );
  });

  async start() {
    await new Promise<void>((done) => this.server.listen(0, "127.0.0.1", done));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }
  stop() {
    this.server.closeAllConnections();
    return new Promise((done) => this.server.close(done));
  }

  private async handle(req: IncomingMessage) {
    const body = await readAll(req);
    if (req.headers.authorization !== "Bearer test-key") return { status: 401, body: "{}" };
    return req.url!.startsWith("/uploads") ? this.upload(req, body) : this.api(JSON.parse(body.toString()));
  }

  private upload(req: IncomingMessage, body: Buffer) {
    if (this.uploadStatus !== 200) return { status: this.uploadStatus, body: "no" };
    if (req.method === "POST") {
      const metadata = Object.fromEntries(
        String(req.headers["upload-metadata"]).split(",").map((pair) => {
          const [key, value] = pair.split(" ");
          return [key, Buffer.from(value!, "base64").toString()];
        }),
      );
      this.uploads.push({ name: metadata.filename!, organizationId: metadata.organizationId!, body, parts: 1 });
    } else {
      const file = this.uploads[Number(req.url!.split("/").pop())]!;
      if (Number(req.headers["upload-offset"]) !== file.body.length) return { status: 409, body: "wrong offset" };
      file.body = Buffer.concat([file.body, body]);
      file.parts++;
    }
    const index = req.method === "POST" ? this.uploads.length - 1 : Number(req.url!.split("/").pop());
    const total = Number(req.headers["upload-length"] ?? this.lengths[index]);
    this.lengths[index] = total;
    const headers = { Location: `/uploads/${index}` };
    if (this.uploads[index]!.body.length < total) return { status: req.method === "POST" ? 201 : 204, headers };
    return { status: 201, headers, body: JSON.stringify({ id: `asset-${index}`, status: "ready" }) };
  }
  private lengths: number[] = [];

  private async api({ query, variables }: { query: string; variables: Record<string, unknown> }) {
    this.requests++;
    let drop = false;
    const view = (post: (typeof this.posts)[number]) => ({ ...post, text: post.input.text, sentAt: null });
    const root = {
      account: { organizations: [{ id: "org-1" }] },
      channel: () => this.channel,
      channels: () => [this.channel],
      post: ({ input }: { input: { id: string } }) => {
        const post = this.posts.find((p) => p.id === input.id)!;
        post.status = this.outcome;
        if (post.status === "sent") post.externalLink = `https://x.com/airlock/status/${post.id}`;
        if (post.status === "error") post.error = { message: "X says this is a duplicate." };
        return view(post);
      },
      posts: () => ({ edges: this.posts.map((node) => ({ node: view(node) })) }),
      createPost: ({ input }: { input: Record<string, unknown> }) => {
        if (this.createReply === "invalid") return { __typename: "InvalidInputError", message: "Text is too long." };
        if (this.createReply === "unexpected") return { __typename: "UnexpectedError", message: "Oops." };
        if (this.createReply === "drop-before-saving") return void (drop = true);
        const post = { id: `post-${this.posts.length + 1}`, input, status: "sending", externalLink: null, error: null };
        this.posts.push(post);
        if (this.createReply === "drop-after-saving") return void (drop = true);
        return { __typename: "PostActionSuccess", post: view(post) };
      },
    };
    if (this.createReply === "rate-limit" && query.includes("createPost")) {
      const errors = [{ message: "Too many", extensions: { code: "RATE_LIMIT_EXCEEDED" } }];
      return { status: 429, body: JSON.stringify({ errors }) };
    }
    const result = await graphql({ schema, source: query, rootValue: root, variableValues: variables });
    if (drop) return null;
    return { status: 200, body: JSON.stringify(result) };
  }
}
