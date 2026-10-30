"use client";

import { useActionState } from "react";
import { signIn, type LoginState } from "./actions";

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(signIn, {});
  const label = "flex flex-col gap-2.5 text-xs font-bold tracking-[0.2em] uppercase";
  const field =
    "min-h-14 w-full border-2 border-[#333] bg-white px-4 text-base font-normal tracking-normal normal-case placeholder:text-[#888] focus:border-gold focus:outline-none";
  return (
    <form action={action} className="flex flex-col gap-5" data-testid="login-form">
      <input type="hidden" name="next" value={next} />
      <label className={label}>
        Email
        <input name="email" type="email" autoComplete="username" required placeholder="name@suntancity.com" className={field} />
      </label>
      <label className={label}>
        Password
        <input name="password" type="password" autoComplete="current-password" required placeholder="Enter your password" className={field} />
      </label>
      {state.error ? (
        <p role="alert" className="text-sm font-semibold text-red-700">
          {state.error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="min-h-14 bg-black px-4 text-[15px] font-extrabold tracking-[0.2em] text-gold-head uppercase transition hover:text-gold-hover disabled:opacity-60"
      >
        {pending ? "Signing in…" : "Sign in"}
      </button>
      {/* Accounts are invite-only and managed by an administrator, so a reset goes through them too. */}
      <details className="text-center text-sm text-[#333]">
        <summary className="cursor-pointer list-none underline underline-offset-2 hover:text-black [&::-webkit-details-marker]:hidden">
          Forgot password?
        </summary>
        <p className="mt-2 text-[#555]">Ask a Leadership Hub administrator to reset it for you.</p>
      </details>
    </form>
  );
}
