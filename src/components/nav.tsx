"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  ["/queue", "Queue"],
  ["/compose", "New post"],
  ["/calendar", "Calendar"],
  ["/log", "Log"],
  ["/brands", "Brands"],
  ["/settings", "Settings"],
] as const;

export function Nav(props: { waiting: number; failed: number; practice: boolean; children: React.ReactNode }) {
  const path = usePathname();
  const counts: Record<string, number> = { "/queue": props.waiting, "/log": props.failed };
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-panel pb-[env(safe-area-inset-bottom)] md:sticky md:top-0 md:flex md:h-dvh md:w-52 md:shrink-0 md:flex-col md:border-t-0 md:border-r md:px-3 md:py-6"
    >
      <p className="mb-6 hidden px-3 text-lg font-bold tracking-tight md:block">GBE Social</p>
      <ul className="flex md:flex-1 md:flex-col md:gap-1">
        {LINKS.map(([href, label]) => {
          const active = path.startsWith(href);
          const count = counts[href] ?? 0;
          return (
            <li key={href} className="flex-1 md:flex-none">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={`relative flex min-h-14 flex-col items-center justify-center text-xs md:min-h-10 md:flex-row md:justify-between md:rounded-lg md:px-3 md:text-sm ${
                  active ? "font-bold text-ink md:bg-canvas" : "text-soft hover:text-ink"
                }`}
              >
                {label}
                {count > 0 && (
                  <span
                    className={`min-w-5 rounded-full px-1.5 text-center text-xs font-semibold text-white ${href === "/log" ? "bg-stop" : "bg-ink"}`}
                  >
                    {count}
                    <span className="sr-only">{href === "/log" ? " failed" : " waiting"}</span>
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
      <div className="hidden space-y-3 px-3 md:block">
        {props.practice ? (
          <p className="rounded-lg bg-warn-bg px-3 py-2 text-xs text-warn">Practice mode. Nothing is sent to real accounts.</p>
        ) : (
          <p className="rounded-lg bg-go-bg px-3 py-2 text-xs text-go">Live. Approved posts publish to your real accounts.</p>
        )}
        {props.children}
      </div>
    </nav>
  );
}
