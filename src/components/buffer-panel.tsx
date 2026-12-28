"use client";

import { useState, useTransition } from "react";
import { refreshBufferAction } from "@/app/actions";
import { PLATFORM_NAMES } from "@/lib/platforms";
import type { BufferAccounts } from "@/server/buffer-accounts";

export function BufferPanel({ buffer }: { buffer: BufferAccounts }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const problem = error ?? buffer.error;
  return (
    <div className="space-y-3">
      {problem && <p role="status" className="rounded-lg bg-warn-bg px-4 py-3 text-sm text-warn">{problem}</p>}
      {buffer.accounts.length > 0 && (
        <ul className="panel divide-y divide-line text-sm">
          {buffer.accounts.map((a) => (
            <li key={a.id} className="flex flex-wrap gap-x-4 px-5 py-3">
              <span className="w-24 font-semibold">{PLATFORM_NAMES[a.platform]}</span>
              <span>{a.name}</span>
              {a.problem && <span className="basis-full text-warn">{a.problem}</span>}
            </li>
          ))}
        </ul>
      )}
      {buffer.hasKey && !problem && buffer.accounts.length === 0 && (
        <p className="hint">Buffer has no Instagram, YouTube, X or TikTok accounts connected yet.</p>
      )}
      {buffer.hasKey && (
        <button
          className="btn"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const result = await refreshBufferAction();
              setError(result.ok ? null : result.message);
            })
          }
        >
          {pending ? "Refreshing…" : "Refresh the list"}
        </button>
      )}
      <p className="hint">Choose which account each brand uses under Brands.</p>
    </div>
  );
}
