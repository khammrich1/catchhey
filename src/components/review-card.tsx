"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { approveAction, archiveAction } from "@/app/actions";
import type { PostStatus } from "@/generated/prisma/enums";
import { CAPTION_LIMITS, captionLength } from "@/lib/caption";
import { PLATFORM_NAMES, type Platform } from "@/lib/platforms";
import type { Issue } from "@/lib/rules";
import type { MediaView } from "@/server/views";
import { useScheduling } from "./conflict-dialog";
import { MediaPreview } from "./media-preview";
import { Issues, StatusBadge } from "./ui";

export interface ReviewPost {
  id: string;
  title: string;
  notes: string;
  source: string;
  /** Los Angeles time for the picker, or empty. */
  suggestedAt: string;
  brand: { name: string; color: string };
  media: MediaView[];
  targets: { id: string; platform: Platform; status: PostStatus; caption: string; issues: Issue[] }[];
}

const SWIPE_DISTANCE = 110;

export function ReviewCard({ post }: { post: ReviewPost }) {
  const [at, setAt] = useState(post.suggestedAt);
  const [tab, setTab] = useState(0);
  const [offset, setOffset] = useState(0);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [archiving, startArchive] = useTransition();
  const { run, pending, error, dialog } = useScheduling();
  const drag = useRef<{ x: number; id: number } | null>(null);

  const target = post.targets[Math.min(tab, post.targets.length - 1)]!;
  const blocked = post.targets.some((t) => t.status === "DRAFT" && t.issues.some((i) => i.level === "error"));
  const busy = pending || archiving;

  const approve = () => run((choice) => approveAction(post.id, at || null, choice));
  const archive = () =>
    startArchive(async () => {
      const result = await archiveAction(post.id);
      setArchiveError(result.ok ? null : result.message);
    });

  function pointerDown(event: React.PointerEvent) {
    // Leave video controls, links and the time picker alone.
    if (busy || (event.target as Element).closest("button, a, input, video, dialog, [data-no-swipe]")) return;
    drag.current = { x: event.clientX, id: event.pointerId };
  }
  function pointerMove(event: React.PointerEvent) {
    if (drag.current?.id !== event.pointerId) return;
    const moved = event.clientX - drag.current.x;
    if (Math.abs(moved) > 8) event.currentTarget.setPointerCapture(event.pointerId);
    setOffset(moved);
  }
  function pointerEnd(event: React.PointerEvent) {
    if (drag.current?.id !== event.pointerId) return;
    const finished = event.type === "pointerup" ? offset : 0;
    drag.current = null;
    setOffset(0);
    if (finished > SWIPE_DISTANCE && !blocked) approve();
    if (finished < -SWIPE_DISTANCE) archive();
  }

  return (
    <article
      aria-label={`${post.brand.name} post`}
      onPointerDown={pointerDown}
      onPointerMove={pointerMove}
      onPointerUp={pointerEnd}
      onPointerCancel={pointerEnd}
      className={`panel relative touch-pan-y overflow-hidden ${offset === 0 ? "transition-transform motion-reduce:transition-none" : "select-none"} ${busy ? "opacity-60" : ""}`}
      style={{ transform: offset ? `translateX(${offset}px) rotate(${offset / 60}deg)` : undefined }}
    >
      {Math.abs(offset) > 30 && (
        <p
          aria-hidden
          className={`absolute top-16 z-10 rounded-lg px-4 py-2 text-lg font-bold text-white ${offset > 0 ? "left-4 bg-go" : "right-4 bg-stop"}`}
        >
          {offset < 0 ? "Archive" : blocked ? "Needs fixing first" : "Approve"}
        </p>
      )}

      <header className="flex items-center gap-3 px-4 py-3">
        <span aria-hidden className="size-4 shrink-0 rounded" style={{ background: post.brand.color }} />
        <h2 className="min-w-0 flex-1 truncate font-bold">{post.brand.name}</h2>
        <p className="shrink-0 text-sm text-soft">{post.source}</p>
      </header>

      <MediaPreview media={post.media} />

      <div className="space-y-4 p-4">
        {post.title && <p className="font-semibold">{post.title}</p>}
        <div data-no-swipe className="flex flex-wrap gap-1" role="group" aria-label="Platform">
          {post.targets.map((t, i) => (
            <button
              key={t.id}
              aria-pressed={t === target}
              onClick={() => setTab(i)}
              className={`min-h-9 rounded-lg px-3 text-sm font-semibold ${t === target ? "bg-ink text-white" : "bg-canvas text-soft hover:text-ink"}`}
            >
              {PLATFORM_NAMES[t.platform]}
              {t.status === "DRAFT" && t.issues.some((x) => x.level === "error") && <span aria-label="needs fixing"> ●</span>}
            </button>
          ))}
        </div>

        <div>
          <p className="max-h-60 overflow-y-auto text-[0.95rem] leading-relaxed break-words whitespace-pre-wrap">
            {target.caption || <span className="text-soft">No caption</span>}
          </p>
          <p className="mt-2 text-xs text-soft tabular-nums">
            {captionLength(target.platform, target.caption)} of {CAPTION_LIMITS[target.platform]} characters
          </p>
        </div>
        {target.status === "DRAFT" ? <Issues issues={target.issues} /> : <StatusBadge status={target.status} />}
        {post.notes && <p className="rounded-lg bg-canvas px-3 py-2 text-sm"><strong>Note: </strong>{post.notes}</p>}

        <label className="block">
          <span className="label">Publish time (Los Angeles)</span>
          <input type="datetime-local" className="field" value={at} onChange={(e) => setAt(e.target.value)} />
        </label>

        {blocked && <p className="text-sm text-stop">Edit this post to fix the marked platforms, then approve it.</p>}
        {(error ?? archiveError) && <p role="alert" className="text-sm text-stop">{error ?? archiveError}</p>}

        <div className="grid grid-cols-[auto_auto_1fr] gap-2">
          <button className="btn btn-stop" onClick={archive} disabled={busy}>Archive</button>
          <Link className="btn" href={`/posts/${post.id}`}>Edit</Link>
          <button className="btn btn-go" onClick={approve} disabled={busy || blocked}>
            {pending ? "Approving…" : at ? "Approve and schedule" : "Approve, no time yet"}
          </button>
        </div>
      </div>
      {dialog}
    </article>
  );
}
