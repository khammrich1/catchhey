import { spawn } from "node:child_process";
import { once } from "node:events";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { PublishError } from "@/server/platforms/types";
import { archivePost, markLive, retryTarget, updatePost } from "@/server/posts";
import { claimTarget, publishDue, recoverStale } from "@/server/publisher";
import {
  getTarget, makeBrand, makeDraft, makeScheduled, minutesFromNow, resetDatabase, setScheduledAt, spyAdapter,
} from "./helpers";

let brandId: string;
beforeEach(async () => {
  await resetDatabase();
  brandId = (await makeBrand()).id;
});

describe("publishing exactly once", () => {
  it("publishes a due post and records the attempt", async () => {
    const { targetId } = await makeScheduled(brandId);
    await publishDue();
    const target = await getTarget(targetId);
    expect(target.status).toBe("PUBLISHED");
    expect(target.externalUrl).toContain("practice.invalid");
    expect(target.attempts).toMatchObject([{ number: 1, outcome: "SUCCEEDED", isPractice: true }]);
  });

  it("sends each post once when ten workers run at the same time", async () => {
    const targets = [];
    for (let i = 0; i < 8; i++) targets.push(await makeScheduled(brandId, new Date(), `post ${i}`));
    const spy = spyAdapter();
    await Promise.all(Array.from({ length: 10 }, () => publishDue(spy.factory)));
    // A busy lock can leave a post for the next run, as in the real worker.
    await publishDue(spy.factory);
    expect(spy.calls.toSorted()).toEqual(targets.map((_, i) => `post ${i}`));
    for (const { targetId } of targets) expect((await getTarget(targetId)).attempts).toHaveLength(1);
  });

  it("sends each post once when separate worker processes compete", async () => {
    for (let i = 0; i < 6; i++) await makeScheduled(brandId, new Date(), `post ${i}`);
    const script = `import("./src/server/publisher.ts").then(async (m) => {
      await m.publishDue(); await m.publishDue(); process.exit(0); })`;
    const workers = Array.from({ length: 3 }, () =>
      spawn(process.execPath, ["--import", "tsx", "-e", script], { env: process.env, stdio: "inherit" }),
    );
    const exits = await Promise.all(workers.map((w) => once(w, "exit")));
    expect(exits.map(([code]) => code)).toEqual([0, 0, 0]);
    expect(await db.publishAttempt.count()).toBe(6);
    expect(await db.postTarget.count({ where: { status: "PUBLISHED" } })).toBe(6);
  }, 30_000);

  it("does not publish again on later runs", async () => {
    await makeScheduled(brandId);
    const spy = spyAdapter();
    await publishDue(spy.factory);
    await publishDue(spy.factory);
    expect(spy.calls).toHaveLength(1);
  });

  it("has a database rule against a second live attempt", async () => {
    const { targetId } = await makeScheduled(brandId);
    await claimTarget(targetId);
    await expect(
      db.publishAttempt.create({ data: { targetId, number: 2, isPractice: true, request: {} } }),
    ).rejects.toThrow(/unique/i);
  });
});

describe("nothing goes out without approval", () => {
  it("ignores drafts, posts not due yet and archived posts", async () => {
    await makeDraft(brandId);
    await makeScheduled(brandId, minutesFromNow(10));
    const archived = await makeScheduled(brandId);
    await archivePost(archived.postId);
    const spy = spyAdapter();
    await publishDue(spy.factory);
    expect(spy.calls).toEqual([]);
  });

  it("sends an edited post back to draft", async () => {
    const { postId, targetId } = await makeScheduled(brandId);
    await updatePost(postId, { targets: [{ platform: "X", caption: "Changed after approval" }] });
    const spy = spyAdapter();
    await publishDue(spy.factory);
    expect(spy.calls).toEqual([]);
    expect(await getTarget(targetId)).toMatchObject({ status: "DRAFT", approvedAt: null, scheduledAt: null });
  });

  it.each(["SCHEDULED", "PUBLISHING", "PUBLISHED", "FAILED"] as const)(
    "has a database rule against jumping from DRAFT to %s",
    async (status) => {
      const { targetId } = await makeDraft(brandId);
      await expect(
        db.postTarget.update({ where: { id: targetId }, data: { status, approvedAt: new Date(), scheduledAt: new Date() } }),
      ).rejects.toThrow(/cannot move from DRAFT/);
    },
  );

  it("has a database rule against approving without an approval time", async () => {
    const { targetId } = await makeDraft(brandId);
    await expect(db.postTarget.update({ where: { id: targetId }, data: { status: "APPROVED" } })).rejects.toThrow();
  });
});

describe("failures", () => {
  it("logs the platform's error and publishes on manual retry", async () => {
    const { targetId } = await makeScheduled(brandId, new Date(), "[mock:fail-once] hi");
    await publishDue();
    const failed = await getTarget(targetId);
    expect(failed).toMatchObject({ status: "FAILED", errorCode: "MOCK_REFUSED" });
    expect(failed.attempts[0]!.response).toMatchObject({ error: { code: 190 } });

    await publishDue();
    expect((await getTarget(targetId)).attempts).toHaveLength(1);

    await retryTarget(targetId);
    await publishDue();
    const done = await getTarget(targetId);
    expect(done.status).toBe("PUBLISHED");
    expect(done.attempts.map((a) => a.outcome)).toEqual(["FAILED", "SUCCEEDED"]);
  });

  it("stops on an unclear result until the owner says what happened", async () => {
    const { targetId } = await makeScheduled(brandId, new Date(), "[mock:timeout] hi");
    await publishDue();
    expect(await getTarget(targetId)).toMatchObject({ status: "FAILED", errorCode: "OUTCOME_UNKNOWN" });
    await expect(retryTarget(targetId)).rejects.toMatchObject({ code: "OUTCOME_UNKNOWN" });

    await markLive(targetId, "https://x.com/test/status/1");
    const live = await getTarget(targetId);
    expect(live).toMatchObject({ status: "PUBLISHED", externalUrl: "https://x.com/test/status/1" });
    expect(live.attempts[0]!.outcome).toBe("SUCCEEDED");
  });

  it("does not let an edit skip the unclear-result check", async () => {
    const { postId } = await makeScheduled(brandId, new Date(), "[mock:timeout] hi");
    await publishDue();
    await expect(updatePost(postId, { targets: [{ platform: "X", caption: "new" }] })).rejects.toMatchObject({
      code: "OUTCOME_UNKNOWN",
    });
  });

  it("retries an unclear result once the owner confirms it is not live", async () => {
    const { targetId } = await makeScheduled(brandId, new Date(), "[mock:timeout] hi");
    await publishDue();
    await retryTarget(targetId, { confirmedNotLive: true });
    await publishDue(spyAdapter(async () => ({ externalId: "1", externalUrl: "https://x.com/1", response: {} })).factory);
    expect((await getTarget(targetId)).status).toBe("PUBLISHED");
  });

  it("treats a crashed worker as unclear and does not resend", async () => {
    const { targetId } = await makeScheduled(brandId);
    await claimTarget(targetId); // Claimed, then the worker dies.
    await recoverStale();
    expect((await getTarget(targetId)).status).toBe("PUBLISHING"); // Too soon to tell.

    await db.postTarget.update({ where: { id: targetId }, data: { heartbeatAt: minutesFromNow(-6) } });
    await recoverStale();
    const spy = spyAdapter();
    await publishDue(spy.factory);
    expect(spy.calls).toEqual([]);
    expect(await getTarget(targetId)).toMatchObject({ status: "FAILED", errorCode: "OUTCOME_UNKNOWN" });
  });

  it("does not give up on its own publish after the computer sleeps", async () => {
    const { targetId } = await makeScheduled(brandId);
    const spy = spyAdapter(async () => {
      await db.postTarget.update({ where: { id: targetId }, data: { heartbeatAt: minutesFromNow(-30) } });
      await recoverStale();
      expect((await getTarget(targetId)).status).toBe("PUBLISHING");
      return { externalId: "1", externalUrl: "https://x.com/1", response: {} };
    });
    await publishDue(spy.factory);
    expect((await getTarget(targetId)).status).toBe("PUBLISHED");
  });

  it("keeps going after one post fails", async () => {
    await makeScheduled(brandId, minutesFromNow(-0.5), "bad");
    const good = await makeScheduled(brandId, new Date(), "good");
    const spy = spyAdapter(async (request) => {
      if (request.caption === "bad") throw new PublishError("NO", "no");
      return { externalId: "1", externalUrl: "https://x.com/1", response: {} };
    });
    await publishDue(spy.factory);
    expect((await getTarget(good.targetId)).status).toBe("PUBLISHED");
  });

  it("does not send posts that are more than an hour late", async () => {
    const { targetId } = await makeScheduled(brandId);
    await setScheduledAt(targetId, minutesFromNow(-61));
    const spy = spyAdapter();
    await publishDue(spy.factory);
    expect(spy.calls).toEqual([]);
    expect(await getTarget(targetId)).toMatchObject({ status: "FAILED", errorCode: "MISSED_SLOT" });
  });
});
