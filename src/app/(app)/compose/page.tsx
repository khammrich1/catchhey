import type { Metadata } from "next";
import Link from "next/link";
import { PostEditor } from "@/components/post-editor";
import { Empty, PageTitle } from "@/components/ui";
import { requireOwner } from "@/server/auth";
import { listEditorBrands } from "@/server/brands";

export const metadata: Metadata = { title: "New post" };

export default async function ComposePage() {
  await requireOwner();
  const brands = await listEditorBrands();
  return (
    <div className="mx-auto max-w-5xl">
      <PageTitle>New post</PageTitle>
      {brands.length > 0 ? (
        <PostEditor brands={brands} />
      ) : (
        <Empty title="No brand has a platform turned on">
          <Link className="btn btn-main" href="/brands">Open brands</Link>
        </Empty>
      )}
    </div>
  );
}
