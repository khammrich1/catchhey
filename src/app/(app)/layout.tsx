import { signOutAction } from "@/app/actions";
import { Nav } from "@/components/nav";
import { requireOwner } from "@/server/auth";
import { db } from "@/server/db";
import { isPracticeMode } from "@/server/platforms";
import { isWorkerRunning } from "@/server/status";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await requireOwner();
  const [waiting, failed, workerRunning] = await Promise.all([
    db.post.count({ where: { archivedAt: null, targets: { some: { status: "DRAFT" } } } }),
    db.postTarget.count({ where: { status: "FAILED", post: { archivedAt: null } } }),
    isWorkerRunning(),
  ]);
  return (
    <div className="md:flex">
      <Nav waiting={waiting} failed={failed} practice={isPracticeMode()}>
        <form action={signOutAction}>
          <button className="text-sm text-soft hover:text-ink">Sign out</button>
        </form>
      </Nav>
      <main className="min-w-0 flex-1 overflow-x-clip px-4 pt-6 pb-28 md:px-8 md:pb-12">
        {!workerRunning && (
          <p role="status" className="mb-6 rounded-lg bg-warn-bg px-4 py-3 text-sm text-warn">
            <strong>The publishing worker is not running.</strong> Scheduled posts won&apos;t go out until it starts.
          </p>
        )}
        {children}
      </main>
    </div>
  );
}
