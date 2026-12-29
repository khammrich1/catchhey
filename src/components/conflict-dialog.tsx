"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import type { ActionResult, ConflictView } from "@/lib/action-result";
import { PLATFORM_NAMES } from "@/lib/platforms";
import { formatDateTime } from "@/lib/time";

type Choice = "warn" | "next" | "override";

/**
 * Runs a scheduling action. If the slot breaks a daily cap or minimum gap, asks what to do
 * and runs it again with the answer.
 */
export function useScheduling() {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<{ conflicts: ConflictView[]; answer: (choice: Choice) => void } | null>(null);

  function run(action: (choice: Choice) => Promise<ActionResult>, done?: () => void, choice: Choice = "warn") {
    setError(null);
    setAsking(null);
    start(async () => {
      const result = await action(choice);
      if (result.ok) done?.();
      else if (result.conflicts) setAsking({ conflicts: result.conflicts, answer: (c) => run(action, done, c) });
      else setError(result.message);
    });
  }

  const dialog = asking && (
    <ConflictDialog conflicts={asking.conflicts} onAnswer={asking.answer} onCancel={() => setAsking(null)} />
  );
  return { run, pending, error, dialog };
}

function ConflictDialog(props: {
  conflicts: ConflictView[];
  onAnswer: (choice: Choice) => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);
  const hasNext = props.conflicts.every((c) => c.nextOpen);
  return (
    <dialog ref={ref} onClose={props.onCancel} aria-labelledby="conflict-title" className="panel m-auto w-full max-w-md p-6">
      <h2 id="conflict-title" className="text-lg font-bold">This slot is over your limit</h2>
      <ul className="mt-3 space-y-3 text-sm">
        {props.conflicts.map((c) => (
          <li key={c.platform} className="rounded-lg bg-warn-bg px-3 py-2 text-warn">
            {c.message}
            {c.nextOpen && (
              <span className="mt-1 block font-semibold">
                Next open for {PLATFORM_NAMES[c.platform]}: {formatDateTime(new Date(c.nextOpen))}
              </span>
            )}
          </li>
        ))}
      </ul>
      <div className="mt-5 flex flex-col gap-2">
        {hasNext && <button className="btn btn-main" onClick={() => props.onAnswer("next")}>Use the next open slot</button>}
        <button className="btn btn-stop" onClick={() => props.onAnswer("override")}>Schedule anyway</button>
        <button className="btn" onClick={props.onCancel}>Cancel</button>
      </div>
    </dialog>
  );
}
