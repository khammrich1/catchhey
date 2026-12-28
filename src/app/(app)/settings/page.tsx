import type { Metadata } from "next";
import { signOutAction } from "@/app/actions";
import { ApiKeys } from "@/components/api-keys";
import { BufferPanel } from "@/components/buffer-panel";
import { PageTitle } from "@/components/ui";
import { formatDateTime } from "@/lib/time";
import { requireOwner } from "@/server/auth";
import { db } from "@/server/db";
import { env } from "@/server/env";
import { bufferAccounts } from "@/server/buffer-accounts";
import { isPracticeMode } from "@/server/platforms";
import { isWorkerRunning } from "@/server/status";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const owner = await requireOwner();
  const [keys, workerRunning, buffer] = await Promise.all([
    db.apiKey.findMany({ where: { revokedAt: null }, orderBy: { createdAt: "desc" } }),
    isWorkerRunning(),
    bufferAccounts(),
  ]);
  const facts = [
    ["Publishing", isPracticeMode() ? "Practice mode. Nothing is sent to real accounts." : "Live, through Buffer"],
    ["Worker", workerRunning ? "Running" : "Not running"],
    ["Media storage", env().STORAGE_DRIVER === "r2" ? "Cloudflare R2" : "Local folder"],
    ["Signed in as", owner.email],
  ];
  return (
    <div className="mx-auto max-w-3xl">
      <PageTitle>Settings</PageTitle>
      <dl className="panel mb-8 divide-y divide-line text-sm">
        {facts.map(([name, value]) => (
          <div key={name} className="flex gap-4 px-5 py-3">
            <dt className="w-32 shrink-0 font-semibold">{name}</dt>
            <dd className="min-w-0 break-words">{value}</dd>
          </div>
        ))}
      </dl>
      <h2 className="mb-1 font-bold">Buffer</h2>
      <p className="hint mb-4">Buffer signs in to your accounts and publishes the posts you approve here.</p>
      <BufferPanel buffer={buffer} />
      <h2 className="mt-8 mb-1 font-bold">Bot API keys</h2>
      <p className="hint mb-4">A bot with a key can upload media and add drafts to your queue. It can never approve or publish.</p>
      <ApiKeys
        keys={keys.map((k) => ({
          id: k.id,
          name: k.name,
          prefix: k.prefix,
          lastUsed: k.lastUsedAt ? `Last used ${formatDateTime(k.lastUsedAt)}` : "Never used",
        }))}
      />
      <form action={signOutAction} className="mt-8 md:hidden">
        <button className="btn">Sign out</button>
      </form>
    </div>
  );
}
