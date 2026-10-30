"use client";

import { useActionState } from "react";
import { signIn, type LoginState } from "./actions";

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(signIn, {});
  const invalid = state.error ? true : undefined;
  const describedBy = state.error ? "login-error" : undefined;
  // Focus is a black outline outside the field: a gold edge alone is too faint on white.
  const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black";
  const label = "flex flex-col gap-2.5 text-xs font-bold tracking-[0.2em] uppercase";
  const field = `min-h-14 w-full border-2 border-[#333] bg-white px-4 text-base font-normal tracking-normal normal-case caret-black placeholder:text-[#6b6b6b] autofill:shadow-[inset_0_0_0_100px_white] focus:border-black focus:outline-none ${focus}`;
  return (
    <form action={action} className="flex flex-col gap-5" data-testid="login-form">
      <input type="hidden" name="next" value={next} />
      <label className={label}>
        Email
        <input
          name="email"
          type="email"
          autoComplete="username"
          required
          placeholder="name@suntancity.com"
          defaultValue={state.email}
          aria-invalid={invalid}
          aria-describedby={describedBy}
          className={field}
        />
      </label>
      <label className={label}>
        Password
        <input
          name="password"
          type="password"
          autoComplete="current-password"
          required
          placeholder="Enter your password"
          aria-invalid={invalid}
          aria-describedby={describedBy}
          className={field}
        />
      </label>
      {state.error ? (
        <p id="login-error" role="alert" className="text-sm font-semibold text-red-700">
          {state.error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className={`min-h-14 bg-black px-4 text-[15px] font-extrabold tracking-[0.2em] text-gold-head uppercase transition-colors hover:text-gold-hover disabled:cursor-wait disabled:opacity-60 ${focus}`}
      >
        {pending ? "Signing in…" : "Sign in"}
      </button>
      {/* Accounts are invite-only and managed by an administrator, so a reset goes through them too. */}
      <details className="text-center text-sm text-[#333]">
        <summary className={`mx-auto inline-flex min-h-11 cursor-pointer list-none items-center px-2 underline underline-offset-2 hover:text-black [&::-webkit-details-marker]:hidden ${focus}`}>
          Forgot password?
        </summary>
        <p className="text-[#555]">Ask a Leadership Hub administrator to reset it for you.</p>
      </details>
    </form>
  );
}
