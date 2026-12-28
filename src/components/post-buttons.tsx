"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { archiveAction, restoreAction } from "@/app/actions";
import type { ActionResult } from "@/lib/action-result";

function PostButton(props: { label: string; className: string; action: () => Promise<ActionResult>; goTo?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex items-center gap-3">
      {error && <span role="alert" className="text-sm text-stop">{error}</span>}
      <button
        className={props.className}
        disabled={pending}
        onClick={() =>
          start(async () => {
            const result = await props.action();
            if (!result.ok) setError(result.message);
            else if (props.goTo) router.push(props.goTo);
          })
        }
      >
        {props.label}
      </button>
    </span>
  );
}

export const ArchiveButton = ({ postId }: { postId: string }) => (
  <PostButton label="Archive" className="btn btn-stop" action={() => archiveAction(postId)} goTo="/queue" />
);
export const RestoreButton = ({ postId }: { postId: string }) => (
  <PostButton label="Restore" className="btn" action={() => restoreAction(postId)} />
);
