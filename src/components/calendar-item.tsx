"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { scheduleAction, unscheduleAction } from "@/app/actions";
import type { PostStatus } from "@/generated/prisma/enums";
import { useScheduling } from "./conflict-dialog";
import { StatusBadge } from "./ui";

interface Item {
  targetId: string;
  postId: string;
  brand: string;
  color: string;
  platform: string;
  status: PostStatus;
  time: string;
  inputTime: string;
  caption: string;
  error: string | null;
  externalUrl: string | null;
}

const MARK: Partial<Record<PostStatus, string>> = { PUBLISHED: "✓", FAILED: "!" };

export function CalendarItem({ item }: { item: Item }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [at, setAt] = useState(item.inputTime);
  const { run, pending, error, dialog } = useScheduling();
  const close = () => ref.current?.close();

  return (
    <>
      <button
        onClick={() => {
          setAt(item.inputTime);
          ref.current?.showModal();
        }}
        className={`flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-xs hover:bg-canvas ${item.status === "FAILED" ? "text-stop" : ""}`}
      >
        <span aria-hidden className="h-4 w-1 shrink-0 rounded-full" style={{ background: item.color }} />
        <span className="min-w-0 flex-1 leading-snug">
          <span className="font-semibold tabular-nums">{item.time}</span> {item.platform}
          <span className="block truncate text-soft">{item.brand}</span>
        </span>
        {MARK[item.status] && <span aria-label={item.status.toLowerCase()} className="font-bold">{MARK[item.status]}</span>}
      </button>

      <dialog ref={ref} aria-label={`${item.brand} on ${item.platform}`} className="panel m-auto w-full max-w-md p-6">
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-lg font-bold">{item.brand} on {item.platform}</h2>
          <StatusBadge status={item.status} />
        </div>
        <p className="mt-3 max-h-48 overflow-y-auto text-sm break-words whitespace-pre-wrap">{item.caption || "No caption"}</p>
        {item.error && <p className="mt-3 text-sm text-stop">{item.error}</p>}
        {item.externalUrl && <p className="mt-3 text-sm break-all text-soft">{item.externalUrl}</p>}
        {item.status === "SCHEDULED" && (
          <label className="mt-4 block">
            <span className="label">Publish time (Los Angeles)</span>
            <input type="datetime-local" className="field" value={at} onChange={(e) => setAt(e.target.value)} />
          </label>
        )}
        {error && <p role="alert" className="mt-3 text-sm text-stop">{error}</p>}
        <div className="mt-5 flex flex-wrap gap-2">
          {item.status === "SCHEDULED" && (
            <>
              <button
                className="btn btn-main"
                disabled={pending || at === item.inputTime}
                onClick={() => run((choice) => scheduleAction(item.targetId, at, choice), close)}
              >
                Change time
              </button>
              <button className="btn btn-stop" disabled={pending} onClick={() => run(() => unscheduleAction(item.targetId), close)}>
                Take off schedule
              </button>
            </>
          )}
          {item.status === "FAILED" && <Link className="btn btn-main" href="/log">Fix or retry</Link>}
          <Link className="btn" href={`/posts/${item.postId}`}>Open post</Link>
          <button className="btn" onClick={close}>Close</button>
        </div>
      </dialog>
      {dialog}
    </>
  );
}

export function NeedsTime(props: { targetId: string; brand: string; color: string; platform: string; text: string }) {
  const [at, setAt] = useState("");
  const { run, pending, error, dialog } = useScheduling();
  return (
    <div className="flex flex-wrap items-center gap-3 px-4 py-3">
      <span aria-hidden className="h-8 w-1 rounded-full" style={{ background: props.color }} />
      <div className="min-w-40 flex-1">
        <p className="text-sm font-semibold">{props.brand} on {props.platform}</p>
        <p className="line-clamp-1 text-sm text-soft">{props.text}</p>
        {error && <p role="alert" className="text-sm text-stop">{error}</p>}
      </div>
      <input
        type="datetime-local"
        className="field w-auto!"
        aria-label={`Publish time for ${props.brand} on ${props.platform}`}
        value={at}
        onChange={(e) => setAt(e.target.value)}
      />
      <button className="btn btn-main" disabled={pending || !at} onClick={() => run((choice) => scheduleAction(props.targetId, at, choice))}>
        Schedule
      </button>
      {dialog}
    </div>
  );
}
