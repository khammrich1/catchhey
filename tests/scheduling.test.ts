import { beforeEach, describe, expect, it } from "vitest";
import { fromInputValue } from "@/lib/time";
import { db } from "@/server/db";
import { approvePost, scheduleTarget } from "@/server/posts";
import { publishDue } from "@/server/publisher";
import { getTarget, makeBrand, makeDraft, makeScheduled, minutesFromNow, resetDatabase, spyAdapter } from "./helpers";

beforeEach(resetDatabase);

const YEAR = new Date().getFullYear() + 1;
/** A Los Angeles time next year. */
const la = (value: string) => fromInputValue(`${YEAR}-${value}`)!;

const conflict = (type: string) => ({
  code: "SLOT_CONFLICT",
  details: { conflicts: [expect.objectContaining({ type })] },
});

describe("daily caps", () => {
  it("warns and changes nothing when the day is full", async () => {
    const brand = await makeBrand({ X: { dailyCap: 1 } });
    await makeScheduled(brand.id, la("06-10T09:00"));
    const second = await makeDraft(brand.id);
    await expect(approvePost(second.postId, la("06-10T18:00"))).rejects.toMatchObject(conflict("DAILY_CAP"));
    expect(await getTarget(second.targetId)).toMatchObject({ status: "DRAFT", scheduledAt: null });
  });

  it("moves to the next open day at the same time when asked", async () => {
    const brand = await makeBrand({ X: { dailyCap: 1 } });
    await makeScheduled(brand.id, la("06-10T09:00"));
    await makeScheduled(brand.id, la("06-11T09:00"));
    const third = await makeDraft(brand.id);
    await approvePost(third.postId, la("06-10T18:00"), "next");
    expect((await getTarget(third.targetId)).scheduledAt).toEqual(la("06-12T18:00"));
  });

  it("records it when the owner goes over the cap", async () => {
    const brand = await makeBrand({ X: { dailyCap: 1 } });
    await makeScheduled(brand.id, la("06-10T09:00"));
    const second = await makeDraft(brand.id);
    await approvePost(second.postId, la("06-10T18:00"), "override");
    expect(await getTarget(second.targetId)).toMatchObject({ status: "SCHEDULED", limitOverride: true });
    const event = await db.auditEvent.findFirst({ where: { targetId: second.targetId, action: "target.scheduled" } });
    expect(event!.detail).toMatchObject({ limitOverride: true });
  });

  it("counts days in Los Angeles, not UTC", async () => {
    const brand = await makeBrand({ X: { dailyCap: 1 } });
    // Same UTC date, different Los Angeles dates.
    await makeScheduled(brand.id, la("06-10T23:30"));
    const nextDay = await makeDraft(brand.id);
    await approvePost(nextDay.postId, la("06-11T00:30"));
    // Different UTC dates, same Los Angeles date.
    const sameDay = await makeDraft(brand.id);
    await expect(approvePost(sameDay.postId, la("06-10T08:00"))).rejects.toMatchObject(conflict("DAILY_CAP"));
  });

  it("keeps brands and platforms separate", async () => {
    const one = await makeBrand({ X: { dailyCap: 1 } });
    const two = await makeBrand({ X: { dailyCap: 1 } }, "other-brand");
    await makeScheduled(one.id, la("06-10T09:00"));
    const other = await makeDraft(two.id);
    await approvePost(other.postId, la("06-10T09:00"));
    expect((await getTarget(other.targetId)).status).toBe("SCHEDULED");
  });

  it("does not count a post against itself when it moves", async () => {
    const brand = await makeBrand({ X: { dailyCap: 1 } });
    const { targetId } = await makeScheduled(brand.id, la("06-10T09:00"));
    await scheduleTarget(targetId, la("06-10T18:00"));
    expect((await getTarget(targetId)).scheduledAt).toEqual(la("06-10T18:00"));
  });

  it("lets only one through when two approvals race for the last slot", async () => {
    const brand = await makeBrand({ X: { dailyCap: 1 } });
    const drafts = await Promise.all([1, 2, 3, 4].map(() => makeDraft(brand.id)));
    const results = await Promise.allSettled(drafts.map((d) => approvePost(d.postId, la("06-10T09:00"))));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.postTarget.count({ where: { status: "SCHEDULED" } })).toBe(1);
  });

  it("checks the cap again when publishing", async () => {
    const brand = await makeBrand();
    const first = await makeScheduled(brand.id, minutesFromNow(-0.5), "first");
    const second = await makeScheduled(brand.id, new Date(), "second");
    // The owner lowers the cap after both were scheduled.
    await db.brandPlatform.updateMany({ data: { dailyCap: 1 } });
    const spy = spyAdapter();
    await publishDue(spy.factory);
    expect(spy.calls).toEqual(["first"]);
    expect((await getTarget(first.targetId)).status).toBe("PUBLISHED");
    expect(await getTarget(second.targetId)).toMatchObject({ status: "FAILED", errorCode: "DAILY_CAP" });
  });

  it("does not hold back a post because of an extra one later that day", async () => {
    const brand = await makeBrand({ X: { dailyCap: 1 } });
    const first = await makeDraft(brand.id);
    await approvePost(first.postId, new Date());
    await makeScheduled(brand.id, minutesFromNow(1), "extra");
    await publishDue();
    expect((await getTarget(first.targetId)).status).toBe("PUBLISHED");
  });
});

describe("minimum gap", () => {
  it("warns inside the gap and offers the first time after it", async () => {
    const brand = await makeBrand({ X: { minGapMinutes: 120 } });
    await makeScheduled(brand.id, la("06-10T09:00"));
    const second = await makeDraft(brand.id);
    await expect(approvePost(second.postId, la("06-10T10:00"))).rejects.toMatchObject({
      details: { conflicts: [{ type: "MIN_GAP", nextOpen: la("06-10T11:00").toISOString() }] },
    });
    await approvePost(second.postId, la("06-10T11:00"));
  });

  it("waits out the gap at publish time instead of failing", async () => {
    const brand = await makeBrand();
    await makeScheduled(brand.id, minutesFromNow(-0.5), "first");
    const second = await makeScheduled(brand.id, new Date(), "second");
    await db.brandPlatform.updateMany({ data: { minGapMinutes: 30 } });
    const spy = spyAdapter();
    await publishDue(spy.factory);
    expect(spy.calls).toEqual(["first"]);
    expect((await getTarget(second.targetId)).status).toBe("SCHEDULED");
  });
});

describe("approval", () => {
  it("refuses times in the past", async () => {
    const brand = await makeBrand();
    const draft = await makeDraft(brand.id);
    await expect(approvePost(draft.postId, minutesFromNow(-5))).rejects.toMatchObject({ code: "TIME_PASSED" });
  });

  it("refuses a post that breaks the platform's rules", async () => {
    const brand = await makeBrand();
    const draft = await makeDraft(brand.id, "x".repeat(281));
    await expect(approvePost(draft.postId, null)).rejects.toMatchObject({ code: "NOT_READY" });
  });

  it("can approve without a time", async () => {
    const brand = await makeBrand();
    const draft = await makeDraft(brand.id);
    await approvePost(draft.postId, null);
    expect(await getTarget(draft.targetId)).toMatchObject({ status: "APPROVED", scheduledAt: null });
  });
});
