import type { Metadata } from "next";
import Link from "next/link";
import { FailedPost } from "@/components/failed-post";
import { Empty, PageTitle } from "@/components/ui";
import type { AttemptOutcome } from "@/generated/prisma/enums";
import { PLATFORM_NAMES } from "@/lib/platforms";
import { formatDateTime } from "@/lib/time";
import { requireOwner } from "@/server/auth";
import { db } from "@/server/db";
import { OUTCOME_UNKNOWN } from "@/server/scheduling";

export const metadata: Metadata = { title: "Log" };

const OUTCOMES: Record<AttemptOutcome, [string, string]> = {
  STARTED: ["Publishing", "text-ink"],
  SUCCEEDED: ["Published", "text-go"],
  FAILED: ["Failed", "text-stop"],
  UNKNOWN: ["Unclear", "text-warn"],
};
const PAGE = 50;

export default async function LogPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  await requireOwner();
  const page = Math.max(1, Math.trunc(Number((await searchParams).page)) || 1);
  const [failed, attempts] = await Promise.all([
    db.postTarget.findMany({
      where: { status: "FAILED", post: { archivedAt: null } },
      include: { post: { include: { brand: true } }, attempts: { select: { id: true, externalId: true } } },
      orderBy: { updatedAt: "desc" },
    }),
    db.publishAttempt.findMany({
      include: { target: { include: { post: { include: { brand: true } } } } },
      orderBy: { startedAt: "desc" },
      skip: (page - 1) * PAGE,
      take: PAGE + 1,
    }),
  ]);

  return (
    <div className="mx-auto max-w-4xl">
      <PageTitle>Publishing log</PageTitle>
      {failed.length > 0 && (
        <section className="mb-8" aria-labelledby="failed">
          <h2 id="failed" className="mb-2 font-bold">Needs you</h2>
          <ul className="space-y-3">
            {failed.map((t) => (
              <li key={t.id}>
                <FailedPost
                  targetId={t.id}
                  postId={t.postId}
                  heading={`${t.post.brand.name} on ${PLATFORM_NAMES[t.platform]}`}
                  caption={t.caption || t.post.title}
                  message={t.errorMessage ?? "No reason was given."}
                  canCheck={t.errorCode === OUTCOME_UNKNOWN && t.attempts.some((a) => a.id === t.currentAttemptId && a.externalId !== null)}
                  unclear={t.errorCode === OUTCOME_UNKNOWN}
                />
              </li>
            ))}
          </ul>
        </section>
      )}

      <h2 className="mb-2 font-bold">Every attempt</h2>
      {attempts.length === 0 ? (
        <Empty title="Nothing has published yet">Each publish attempt is recorded here, including failures.</Empty>
      ) : (
        <ul className="panel divide-y divide-line">
          {attempts.slice(0, PAGE).map((a) => {
            const [label, style] = OUTCOMES[a.outcome];
            return (
              <li key={a.id} className="px-5 py-3 text-sm">
                <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                  <span className={`w-20 font-bold ${style}`}>{label}</span>
                  <Link href={`/posts/${a.target.postId}`} className="font-semibold hover:underline">
                    {a.target.post.brand.name} on {PLATFORM_NAMES[a.target.platform]}
                  </Link>
                  {a.isPractice && <span className="rounded bg-warn-bg px-1.5 text-xs font-semibold text-warn">Practice</span>}
                  {a.number > 1 && <span className="text-soft">Attempt {a.number}</span>}
                  <span className="text-soft tabular-nums md:ml-auto">{formatDateTime(a.startedAt)}</span>
                </div>
                {a.errorMessage && <p className={`mt-1 ${a.outcome === "SUCCEEDED" ? "text-soft" : "text-stop"}`}>{a.errorMessage}</p>}
                {a.externalUrl &&
                  (a.isPractice ? (
                    <p className="mt-1 break-all text-soft">{a.externalUrl}</p>
                  ) : (
                    <a className="mt-1 block break-all underline" href={a.externalUrl} target="_blank" rel="noreferrer">{a.externalUrl}</a>
                  ))}
                <details className="mt-1">
                  <summary className="text-soft hover:text-ink">What was sent and received</summary>
                  <pre className="mt-2 max-h-80 overflow-auto rounded-lg bg-canvas p-3 text-xs break-words whitespace-pre-wrap">
                    {JSON.stringify({ sent: a.request, received: a.response, errorCode: a.errorCode }, null, 2)}
                  </pre>
                </details>
              </li>
            );
          })}
        </ul>
      )}
      <div className="mt-4 flex justify-between">
        {page > 1 ? <Link className="btn" href={`/log?page=${page - 1}`}>Newer</Link> : <span />}
        {attempts.length > PAGE && <Link className="btn" href={`/log?page=${page + 1}`}>Older</Link>}
      </div>
    </div>
  );
}
