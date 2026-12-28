"use client";

import { useState, useTransition } from "react";
import { createKeyAction, revokeKeyAction } from "@/app/actions";

export function ApiKeys({ keys }: { keys: { id: string; name: string; prefix: string; lastUsed: string }[] }) {
  const [name, setName] = useState("");
  const [created, setCreated] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <div className="space-y-4">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const result = await createKeyAction(name);
            if (!result.ok) return setError(result.message);
            setError(null);
            setCreated(result.data);
            setCopied(false);
            setName("");
          });
        }}
      >
        <input className="field" aria-label="Key name" placeholder="Name, such as Airlock assistant" value={name} onChange={(e) => setName(e.target.value)} required />
        <button className="btn btn-main shrink-0" disabled={pending}>Create key</button>
      </form>
      {error && <p role="alert" className="text-sm text-stop">{error}</p>}
      {created && (
        <div role="status" className="rounded-lg bg-go-bg p-4 text-sm">
          <p className="font-semibold">Copy this key now. It won&apos;t be shown again.</p>
          <code className="mt-2 block break-all select-all">{created}</code>
          <button
            className="btn mt-3"
            onClick={() => navigator.clipboard.writeText(created).then(() => setCopied(true), () => setError("Copy it by hand. The browser blocked the clipboard."))}
          >
            {copied ? "Copied" : "Copy key"}
          </button>
        </div>
      )}
      {keys.length > 0 && (
        <ul className="panel divide-y divide-line">
          {keys.map((k) => (
            <li key={k.id} className="flex items-center gap-4 px-5 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{k.name}</p>
                <p className="hint"><code>{k.prefix}…</code> {k.lastUsed}</p>
              </div>
              <button
                className="btn btn-stop"
                disabled={pending}
                onClick={() => {
                  if (confirming !== k.id) return setConfirming(k.id);
                  start(async () => {
                    const result = await revokeKeyAction(k.id);
                    if (!result.ok) setError(result.message);
                  });
                }}
              >
                {confirming === k.id ? "Confirm: stop this key" : "Revoke"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
