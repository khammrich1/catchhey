import "server-only";
import type { EditorBrand } from "@/components/post-editor";
import type { Brand, BrandPlatform } from "@/generated/prisma/client";
import { db } from "./db";

export const brandOrder = [{ sortOrder: "asc" as const }, { name: "asc" as const }];

export const editorBrand = (brand: Brand & { platforms: BrandPlatform[] }): EditorBrand => ({
  id: brand.id,
  name: brand.name,
  platforms: brand.platforms
    .filter((p) => p.enabled)
    .map(({ platform, hashtags, landingUrl }) => ({ platform, hashtags, landingUrl })),
});

/** Brands that have at least one platform to post to. */
export async function listEditorBrands() {
  const brands = await db.brand.findMany({ include: { platforms: { orderBy: { platform: "asc" } } }, orderBy: brandOrder });
  return brands.map(editorBrand).filter((b) => b.platforms.length > 0);
}
