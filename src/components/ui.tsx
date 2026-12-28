import type { PostStatus } from "@/generated/prisma/enums";
import type { Issue } from "@/lib/rules";

const STATUS: Record<PostStatus, [label: string, style: string]> = {
  DRAFT: ["Needs approval", "bg-canvas text-ink"],
  APPROVED: ["Approved, no time", "bg-warn-bg text-warn"],
  SCHEDULED: ["Scheduled", "bg-ink text-white"],
  PUBLISHING: ["Publishing", "bg-ink text-white"],
  PUBLISHED: ["Published", "bg-go-bg text-go"],
  FAILED: ["Failed", "bg-stop-bg text-stop"],
};

export function StatusBadge({ status }: { status: PostStatus }) {
  const [label, style] = STATUS[status];
  return <span className={`inline-block rounded-md px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${style}`}>{label}</span>;
}

export function Issues({ issues }: { issues: Issue[] }) {
  if (issues.length === 0) return null;
  return (
    <ul className="space-y-1 text-sm">
      {issues.map(({ level, message }) => (
        <li key={message} className={level === "error" ? "text-stop" : "text-warn"}>
          <strong>{level === "error" ? "Fix: " : "Check: "}</strong>
          {message}
        </li>
      ))}
    </ul>
  );
}

export function PageTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-bold tracking-tight">{children}</h1>
      {action}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="panel px-6 py-14 text-center">
      <p className="text-lg font-semibold">{title}</p>
      {children && <div className="mt-2 text-sm text-soft">{children}</div>}
    </div>
  );
}
