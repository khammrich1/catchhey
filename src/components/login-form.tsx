"use client";

import { useActionState } from "react";
import { signInAction } from "@/app/actions";

export function LoginForm() {
  const [error, action, pending] = useActionState(signInAction, null);
  return (
    <form action={action} className="panel space-y-4 p-5">
      <label className="block">
        <span className="label">Email</span>
        <input className="field" type="email" name="email" autoComplete="username" required />
      </label>
      <label className="block">
        <span className="label">Password</span>
        <input className="field" type="password" name="password" autoComplete="current-password" required />
      </label>
      {error && <p role="alert" className="text-sm text-stop">{error}</p>}
      <button className="btn btn-main w-full" disabled={pending}>{pending ? "Signing in…" : "Sign in"}</button>
    </form>
  );
}
