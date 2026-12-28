import type { Metadata } from "next";
import Link from "next/link";
import { PageTitle } from "@/components/ui";
import { PLATFORM_NAMES } from "@/lib/platforms";
import { requireOwner } from "@/server/auth";
import { brandOrder } from "@/server/brands";
import { db } from "@/server/db";

export const metadata: Metadata = { title: "Brands" };

export default async function BrandsPage() {
  await requireOwner();
  const brands = await db.brand.findMany({
    include: { platforms: { where: { enabled: true }, orderBy: { platform: "asc" } } },
    orderBy: brandOrder,
  });
  return (
    <div className="mx-auto max-w-3xl">
      <PageTitle>Brands</PageTitle>
      <ul className="panel divide-y divide-line">
        {brands.map((b) => (
          <li key={b.id}>
            <Link href={`/brands/${b.slug}`} className="flex items-center gap-4 px-5 py-4 hover:bg-canvas">
              {b.logoMediaId ? (
                <img src={`/api/media/${b.logoMediaId}`} alt="" className="size-10 rounded-lg object-contain" />
              ) : (
                <span aria-hidden className="size-10 rounded-lg" style={{ background: b.primaryColor }} />
              )}
              <span className="min-w-0 flex-1">
                <span className="block font-bold">{b.name}</span>
                <span className="hint block">{b.platforms.map((p) => PLATFORM_NAMES[p.platform]).join(", ") || "No platforms on"}</span>
              </span>
              {b.isPlaceholder && <span className="rounded bg-warn-bg px-2 py-1 text-xs font-semibold text-warn">Needs details</span>}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
