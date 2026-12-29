import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PostEditor } from "@/components/post-editor";
import { ArchiveButton, RestoreButton } from "@/components/post-buttons";
import { PageTitle, StatusBadge } from "@/components/ui";
import { PLATFORM_NAMES } from "@/lib/platforms";
import { formatDateTime, toInputValue } from "@/lib/time";
import { requireOwner } from "@/server/auth";
import { editorBrand } from "@/server/brands";
import { db } from "@/server/db";
import { postInclude } from "@/server/posts";
import { mediaView } from "@/server/views";

export const metadata: Metadata = { title: "Edit post" };

export default async function PostPage({ params }: { params: Promise<{ id: string }> }) {
  await requireOwner();
  const post = await db.post.findUnique({ where: { id: (await params).id }, include: postInclude });
  if (!post) notFound();
  return (
    <div className="mx-auto max-w-5xl">
      <PageTitle action={post.archivedAt ? <RestoreButton postId={post.id} /> : <ArchiveButton postId={post.id} />}>
        {post.brand.name} post
      </PageTitle>
      <ul className="panel mb-6 divide-y divide-line">
        {post.targets.map((t) => (
          <li key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-sm">
            <span className="w-24 font-semibold">{PLATFORM_NAMES[t.platform]}</span>
            <StatusBadge status={t.status} />
            {(t.publishedAt ?? t.scheduledAt) && <span className="text-soft">{formatDateTime((t.publishedAt ?? t.scheduledAt)!)}</span>}
            {t.errorMessage && <span className="text-stop">{t.errorMessage}</span>}
          </li>
        ))}
      </ul>
      {post.archivedAt ? (
        <p className="hint">This post is archived. Restore it to make changes.</p>
      ) : (
        <PostEditor
          key={post.updatedAt.getTime()}
          brands={[editorBrand(post.brand)]}
          post={{
            id: post.id,
            title: post.title,
            notes: post.notes,
            proposedAt: post.proposedAt ? toInputValue(post.proposedAt) : "",
            media: post.media.map((m) => mediaView(m.media)),
            captions: Object.fromEntries(post.targets.map((t) => [t.platform, t.caption])),
            locked: post.targets.filter((t) => t.status === "PUBLISHING" || t.status === "PUBLISHED").map((t) => t.platform),
          }}
        />
      )}
    </div>
  );
}
