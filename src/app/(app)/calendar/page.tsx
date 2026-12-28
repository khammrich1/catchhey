import { DateTime } from "luxon";
import type { Metadata } from "next";
import Link from "next/link";
import { CalendarItem, NeedsTime } from "@/components/calendar-item";
import { Empty, PageTitle } from "@/components/ui";
import { PLATFORM_NAMES, type Platform } from "@/lib/platforms";
import { dayKey, formatTime, TIME_ZONE, toInputValue } from "@/lib/time";
import { requireOwner } from "@/server/auth";
import { brandOrder } from "@/server/brands";
import { db } from "@/server/db";
import { isPracticeMode } from "@/server/platforms";

export const metadata: Metadata = { title: "Calendar" };

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ month?: string; brand?: string }> }) {
  await requireOwner();
  const { month, brand: brandSlug } = await searchParams;
  const now = DateTime.now().setZone(TIME_ZONE);
  const asked = month && /^\d{4}-\d{2}$/.test(month) ? DateTime.fromISO(`${month}-01`, { zone: TIME_ZONE }) : now;
  const first = (asked.isValid ? asked : now).startOf("month");
  // Weeks start on Sunday. Luxon counts Monday as 1 and Sunday as 7.
  const start = first.minus({ days: first.weekday % 7 });
  const weeks = Math.ceil(((first.weekday % 7) + first.daysInMonth!) / 7);
  const end = start.plus({ weeks });
  const window = { gte: start.toJSDate(), lt: end.toJSDate() };

  const brandFilter = brandSlug ? { slug: brandSlug } : undefined;
  const include = { post: { include: { brand: { include: { platforms: true } } } } };
  const [brands, targets, unscheduled] = await Promise.all([
    db.brand.findMany({ orderBy: brandOrder }),
    db.postTarget.findMany({
      where: {
        post: { archivedAt: null, brand: brandFilter },
        OR: [
          { status: "PUBLISHED", publishedAt: window },
          { status: { in: ["SCHEDULED", "PUBLISHING", "FAILED"] }, scheduledAt: window },
        ],
      },
      include,
    }),
    db.postTarget.findMany({
      where: { status: "APPROVED", post: { archivedAt: null, brand: brandFilter } },
      include,
      orderBy: { approvedAt: "asc" },
    }),
  ]);

  type Item = { at: Date; target: (typeof targets)[number] };
  const days = new Map<string, Item[]>();
  for (const target of targets) {
    const at = target.status === "PUBLISHED" ? target.publishedAt! : target.scheduledAt!;
    const key = dayKey(at);
    days.set(key, [...(days.get(key) ?? []), { at, target }]);
  }

  /** Brand and platform pairs that go over their cap that day. */
  function overCap(items: Item[]) {
    const counts = new Map<string, { brand: string; platform: Platform; count: number; cap: number }>();
    for (const { target } of items) {
      if (target.approvedInPractice !== isPracticeMode()) continue;
      if (target.status === "FAILED" && target.errorCode !== "OUTCOME_UNKNOWN") continue;
      const { brand } = target.post;
      const key = `${brand.id}:${target.platform}`;
      const cap = brand.platforms.find((p) => p.platform === target.platform)?.dailyCap ?? 1;
      counts.set(key, { brand: brand.name, platform: target.platform, cap, count: (counts.get(key)?.count ?? 0) + 1 });
    }
    return [...counts.values()].filter((c) => c.count > c.cap);
  }

  const link = (to: DateTime | null, brand = brandSlug) => {
    const query = new URLSearchParams();
    if (to) query.set("month", to.toFormat("yyyy-MM"));
    if (brand) query.set("brand", brand);
    return `/calendar?${query}`;
  };
  const dates = Array.from({ length: weeks * 7 }, (_, i) => start.plus({ days: i }));

  return (
    <div>
      <PageTitle
        action={
          <div className="flex items-center gap-2">
            <Link className="btn" href={link(first.minus({ months: 1 }))} aria-label="Previous month">‹</Link>
            <Link className="btn" href={link(null)}>Today</Link>
            <Link className="btn" href={link(first.plus({ months: 1 }))} aria-label="Next month">›</Link>
          </div>
        }
      >
        {first.toFormat("LLLL yyyy")}
      </PageTitle>

      <nav aria-label="Filter by brand" className="mb-4 flex flex-wrap gap-1">
        {[{ slug: "", name: "All brands", primaryColor: "" }, ...brands].map((b) => {
          const active = (brandSlug ?? "") === b.slug;
          return (
            <Link
              key={b.slug}
              href={link(first, b.slug)}
              aria-current={active ? "true" : undefined}
              className={`flex min-h-9 items-center gap-2 rounded-lg px-3 text-sm font-semibold ${active ? "bg-ink text-white" : "text-soft hover:text-ink"}`}
            >
              {b.primaryColor && <span aria-hidden className="size-2.5 rounded-sm" style={{ background: b.primaryColor }} />}
              {b.name}
            </Link>
          );
        })}
      </nav>
      <p className="hint mb-4">All times are Los Angeles time.</p>

      {unscheduled.length > 0 && (
        <section className="mb-6" aria-labelledby="needs-time">
          <h2 id="needs-time" className="mb-2 font-bold">Approved, waiting for a time</h2>
          <ul className="panel divide-y divide-line">
            {unscheduled.map((t) => (
              <li key={t.id}>
                <NeedsTime
                  targetId={t.id}
                  brand={t.post.brand.name}
                  color={t.post.brand.primaryColor}
                  platform={PLATFORM_NAMES[t.platform]}
                  text={t.caption || t.post.title}
                />
              </li>
            ))}
          </ul>
        </section>
      )}

      {days.size === 0 && <div className="md:hidden"><Empty title="Nothing is scheduled this month" /></div>}
      <div className="hidden grid-cols-7 gap-px text-sm font-semibold text-soft md:grid">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => <div key={d} className="px-2 pb-2">{d}</div>)}
      </div>
      <ol className="space-y-3 md:grid md:grid-cols-7 md:gap-px md:space-y-0 md:overflow-hidden md:rounded-xl md:border md:border-line md:bg-line">
        {dates.map((date) => {
          const key = date.toFormat("yyyy-MM-dd");
          const items = (days.get(key) ?? []).sort((a, b) => a.at.getTime() - b.at.getTime());
          const over = overCap(items);
          const isToday = date.hasSame(now, "day");
          return (
            <li
              key={key}
              // On phones, only days with posts are listed.
              className={`min-w-0 rounded-xl border border-line bg-panel p-3 md:min-h-28 md:rounded-none md:border-0 md:p-2 ${items.length === 0 ? "hidden md:block" : ""} ${date.month !== first.month ? "md:bg-canvas" : ""}`}
            >
              <p className={`mb-1 text-sm tabular-nums ${isToday ? "font-bold" : "text-soft"}`}>
                <span className="md:hidden">{date.toFormat("cccc, LLL d")}</span>
                <span className={`hidden md:inline ${isToday ? "rounded bg-ink px-1.5 py-0.5 text-white" : ""}`}>{date.day}</span>
              </p>
              {over.map((o) => (
                <p key={`${o.brand}${o.platform}`} className="mb-1 rounded bg-warn-bg px-2 py-1 text-xs font-semibold text-warn">
                  Over the cap: {o.brand} has {o.count} {PLATFORM_NAMES[o.platform]} posts, limit {o.cap}
                </p>
              ))}
              <ul className="space-y-1">
                {items.map(({ at, target }) => (
                  <li key={target.id}>
                    <CalendarItem
                      item={{
                        targetId: target.id,
                        postId: target.postId,
                        brand: target.post.brand.name,
                        color: target.post.brand.primaryColor,
                        platform: PLATFORM_NAMES[target.platform],
                        status: target.status,
                        time: formatTime(at),
                        inputTime: toInputValue(at),
                        caption: target.caption,
                        error: target.errorMessage,
                        externalUrl: target.externalUrl,
                      }}
                    />
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
