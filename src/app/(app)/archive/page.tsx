import type { Metadata } from "next";
import Link from "next/link";
import { RestoreButton } from "@/components/post-buttons";
import { Empty, PageTitle } from "@/components/ui";
import { PLATFORM_NAMES } from "@/lib/platforms";
import { formatDateTime } from "@/lib/time";
import { requireOwner } from "@/server/auth";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "Archived posts" };

export default async function ArchivePage() {
  await requireOwner();
  const posts = await db.post.findMany({
    where: { archivedAt: { not: null } },
    include: { brand: true, targets: { orderBy: { platform: "asc" } } },
    orderBy: { archivedAt: "desc" },
    take: 100,
  });
  return (
    <div className="mx-auto max-w-3xl">
      <PageTitle action={<Link className="text-sm text-soft underline hover:text-ink" href="/queue">Back to queue</Link>}>
        Archived posts
      </PageTitle>
      {posts.length === 0 ? (
        <Empty title="Nothing is archived" />
      ) : (
        <ul className="panel divide-y divide-line">
          {posts.map((post) => (
            <li key={post.id} className="flex items-center gap-4 px-5 py-4">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{post.brand.name}</p>
                <p className="truncate text-sm">{post.title || post.targets[0]?.caption || "No caption"}</p>
                <p className="hint">
                  {post.targets.map((t) => PLATFORM_NAMES[t.platform]).join(", ")}. Archived {formatDateTime(post.archivedAt!)}.
                </p>
              </div>
              <RestoreButton postId={post.id} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
