import type { Metadata } from "next";
import Link from "next/link";
import { ReviewCard } from "@/components/review-card";
import { Empty, PageTitle } from "@/components/ui";
import { toInputValue } from "@/lib/time";
import { requireOwner } from "@/server/auth";
import { db } from "@/server/db";
import { issuesFor, postInclude } from "@/server/posts";
import { mediaView } from "@/server/views";

export const metadata: Metadata = { title: "Queue" };

export default async function QueuePage() {
  await requireOwner();
  const posts = await db.post.findMany({
    where: { archivedAt: null, targets: { some: { status: "DRAFT" } } },
    include: { ...postInclude, apiKey: { select: { name: true } } },
    // Soonest suggested time first, then oldest.
    orderBy: [{ proposedAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
    take: 50,
  });
  const now = new Date();
  return (
    <div className="mx-auto max-w-xl">
      <PageTitle action={<Link className="text-sm text-soft underline hover:text-ink" href="/archive">Archived posts</Link>}>
        Waiting for approval
      </PageTitle>
      {posts.length === 0 ? (
        <Empty title="Nothing is waiting for you">
          <p className="mb-4">New drafts from you or your bots show up here.</p>
          <Link className="btn btn-main" href="/compose">Write a post</Link>
        </Empty>
      ) : (
        <>
          <p className="hint mb-4">Swipe right to approve, left to archive, or use the buttons.</p>
          <div className="space-y-6 overflow-x-clip">
            {posts.map((post) => (
              <ReviewCard
                key={`${post.id}-${post.updatedAt.getTime()}`}
                post={{
                  id: post.id,
                  title: post.title,
                  notes: post.notes,
                  source: post.createdBy === "BOT" ? `From ${post.apiKey?.name ?? "a bot"}` : "From you",
                  suggestedAt: post.proposedAt && post.proposedAt > now ? toInputValue(post.proposedAt) : "",
                  brand: { name: post.brand.name, color: post.brand.primaryColor },
                  media: post.media.map((m) => mediaView(m.media)),
                  targets: post.targets.map((t) => ({
                    id: t.id,
                    platform: t.platform,
                    status: t.status,
                    caption: t.caption,
                    issues: issuesFor(post, t),
                  })),
                }}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
