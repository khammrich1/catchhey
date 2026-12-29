import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BrandEditor } from "@/components/brand-editor";
import { PageTitle } from "@/components/ui";
import { PLATFORMS } from "@/lib/platforms";
import { requireOwner } from "@/server/auth";
import { bufferAccounts } from "@/server/buffer-accounts";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "Brand settings" };

export default async function BrandPage({ params }: { params: Promise<{ slug: string }> }) {
  await requireOwner();
  const brand = await db.brand.findUnique({ where: { slug: (await params).slug }, include: { platforms: true } });
  if (!brand) notFound();
  const buffer = await bufferAccounts();
  return (
    <div className="mx-auto max-w-3xl">
      <PageTitle action={<Link className="text-sm text-soft underline hover:text-ink" href="/brands">All brands</Link>}>{brand.name}</PageTitle>
      {brand.isPlaceholder && (
        <p className="mb-6 rounded-lg bg-warn-bg px-4 py-3 text-sm text-warn">These details are placeholders. Fill them in and save.</p>
      )}
      <BrandEditor
        brandId={brand.id}
        buffer={buffer}
        initial={{
          name: brand.name,
          description: brand.description,
          website: brand.website,
          primaryColor: brand.primaryColor,
          secondaryColor: brand.secondaryColor,
          accentColor: brand.accentColor,
          headingFont: brand.headingFont,
          bodyFont: brand.bodyFont,
          logoMediaId: brand.logoMediaId,
          platforms: PLATFORMS.map((platform) => {
            const p = brand.platforms.find((x) => x.platform === platform);
            return {
              platform,
              enabled: p?.enabled ?? false,
              handle: p?.handle ?? "",
              hashtags: p?.hashtags.join(" ") ?? "",
              landingUrl: p?.landingUrl ?? "",
              dailyCap: p?.dailyCap ?? 1,
              minGapMinutes: p?.minGapMinutes ?? 0,
              bufferChannelId: p?.bufferChannelId ?? null,
              youtubeCategoryId: p?.youtubeCategoryId ?? "22",
              tiktokPromotional: p?.tiktokPromotional ?? true,
            };
          }),
        }}
      />
    </div>
  );
}
