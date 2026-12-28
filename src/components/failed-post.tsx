"use client";

import Link from "next/link";
import { useState } from "react";
import { checkUnclearAction, markLiveAction, retryAction } from "@/app/actions";
import { useScheduling } from "./conflict-dialog";

export function FailedPost(props: {
  targetId: string;
  postId: string;
  heading: string;
  caption: string;
  message: string;
  /** The platform never confirmed, so the owner has to check before retrying. */
  unclear: boolean;
  /** Buffer has the post, so it can be asked what happened. */
  canCheck: boolean;
}) {
  const [at, setAt] = useState("");
  const [url, setUrl] = useState("");
  const { run, pending, error, dialog } = useScheduling();
  const retry = () =>
    run((onConflict) => retryAction(props.targetId, { at: at || null, confirmedNotLive: props.unclear, onConflict }));

  return (
    <article className="panel space-y-3 p-5" aria-label={props.heading}>
      <div>
        <h3 className="font-bold">{props.heading}</h3>
        <p className="line-clamp-2 text-sm text-soft">{props.caption}</p>
      </div>
      <p className="text-sm text-stop">{props.message}</p>
      {props.unclear && (
        <div className="rounded-lg bg-warn-bg p-4 text-sm text-warn">
          {props.canCheck && (
            <button className="btn mb-3 text-ink" disabled={pending} onClick={() => run(() => checkUnclearAction(props.targetId))}>
              Ask Buffer what happened
            </button>
          )}
          <p className="font-semibold">Check the account before doing anything here. Is the post live?</p>
          <div className="mt-3 flex flex-wrap gap-2 text-ink">
            <input
              className="field min-w-52 flex-1"
              type="url"
              aria-label="Link to the live post"
              placeholder="https:// link to the live post"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
            <button className="btn" disabled={pending || !url} onClick={() => run(() => markLiveAction(props.targetId, url))}>
              It&apos;s live
            </button>
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <label>
          <span className="label">Retry at (blank for now)</span>
          <input type="datetime-local" className="field" value={at} onChange={(e) => setAt(e.target.value)} />
        </label>
        <button className="btn btn-main" disabled={pending} onClick={retry}>
          {props.unclear ? "It's not live, retry" : "Retry"}
        </button>
        {!props.unclear && <Link className="btn" href={`/posts/${props.postId}`}>Edit post</Link>}
      </div>
      {error && <p role="alert" className="text-sm text-stop">{error}</p>}
      {dialog}
    </article>
  );
}
