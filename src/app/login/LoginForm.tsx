"use client";

import { useActionState } from "react";
import { signIn, type LoginState } from "./actions";

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(signIn, {});
  const field = "min-h-11 w-full rounded-lg border border-line bg-white px-3 text-sm";
  return (
    <form action={action} className="flex flex-col gap-3" data-testid="login-form">
      <input type="hidden" name="next" value={next} />
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Email
        <input name="email" type="email" autoComplete="username" required className={field} />
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Password
        <input name="password" type="password" autoComplete="current-password" required className={field} />
      </label>
      {state.error ? (
        <p role="alert" className="text-sm font-semibold text-red-700">
          {state.error}
        </p>
      ) : null}
      <button type="submit" disabled={pending} className="min-h-11 rounded-lg bg-ink px-4 text-sm font-bold text-paper disabled:opacity-60">
        {pending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
