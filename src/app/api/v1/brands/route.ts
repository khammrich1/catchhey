import { requireApiKey } from "@/server/api-keys";
import { db } from "@/server/db";
import { route } from "@/server/http";

export const GET = route(async (request) => {
  await requireApiKey(request);
  const brands = await db.brand.findMany({
    include: { platforms: { where: { enabled: true }, orderBy: { platform: "asc" } } },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
  return Response.json({
    brands: brands.map((b) => ({
      slug: b.slug,
      name: b.name,
      description: b.description,
      website: b.website,
      colors: { primary: b.primaryColor, secondary: b.secondaryColor, accent: b.accentColor },
      fonts: { heading: b.headingFont, body: b.bodyFont },
      detailsConfirmed: !b.isPlaceholder,
      platforms: b.platforms.map((p) => ({
        platform: p.platform,
        handle: p.handle,
        hashtags: p.hashtags,
        landingUrl: p.landingUrl,
        dailyCap: p.dailyCap,
        minGapMinutes: p.minGapMinutes,
      })),
    })),
  });
});
