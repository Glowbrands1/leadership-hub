"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { Field, EyeIcon, EyeOffIcon, LockIcon, Spinner } from "@/app/login/LoginForm";
import { MIN_PASSWORD } from "@/lib/password";
import { changePassword, type PasswordState } from "./actions";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black";
const input = "h-full min-w-0 flex-1 bg-transparent text-base text-ink caret-black outline-none placeholder:text-[#6b6b6b] autofill:shadow-[inset_0_0_0_100px_white]";

export function PasswordForm() {
  const [state, action, pending] = useActionState<PasswordState, FormData>(changePassword, {});
  const [show, setShow] = useState(false);
  const invalid = state.error ? true : undefined;
  const describedBy = state.error ? "password-error password-help" : "password-help";

  if (state.done) {
    return (
      <div role="status" className="flex flex-col gap-4" data-testid="password-done">
        <p className="m-0 text-[15px] font-semibold">Your password was changed. Other devices were signed out.</p>
        <Link href="/meetings" className={`inline-flex min-h-11 items-center self-start rounded-lg text-sm font-semibold underline underline-offset-2 ${focus}`}>
          Back to meetings
        </Link>
      </div>
    );
  }

  const toggle = (
    <button
      type="button"
      onClick={() => setShow((v) => !v)}
      aria-label={show ? "Hide passwords" : "Show passwords"}
      aria-pressed={show}
      className={`-mr-2 grid size-11 shrink-0 place-items-center rounded-lg text-[#6b6b6b] transition-colors hover:text-black ${focus}`}
    >
      {show ? <EyeOffIcon /> : <EyeIcon />}
    </button>
  );
  const field = (id: string, name: string, label: string, autoComplete: string, withToggle = false) => (
    <Field label={label} htmlFor={id} icon={<LockIcon />} trailing={withToggle ? toggle : undefined}>
      <input id={id} name={name} type={show ? "text" : "password"} autoComplete={autoComplete} required aria-invalid={invalid} aria-describedby={describedBy} className={input} />
    </Field>
  );

  return (
    <form action={action} className="flex flex-col gap-5" data-testid="password-form">
      {field("pw-current", "current", "Current password", "current-password", true)}
      {field("pw-new", "next", "New password", "new-password")}
      {field("pw-confirm", "confirm", "New password again", "new-password")}
      <p id="password-help" className="m-0 text-sm text-[#555]">
        At least {MIN_PASSWORD} characters, and different from your current password. Other devices will be signed out.
      </p>
      {state.error ? (
        <p id="password-error" role="alert" className="m-0 text-sm font-semibold text-red-700">
          {state.error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className={`mt-1 flex min-h-14 items-center justify-center gap-2.5 rounded-xl bg-black px-4 text-base font-bold text-gold-head transition-[box-shadow,color] duration-300 hover:text-gold-hover hover:shadow-[0_0_0_1px_rgba(217,185,62,0.5),0_8px_28px_rgba(217,185,62,0.38)] disabled:cursor-wait disabled:opacity-80 ${focus}`}
      >
        {pending ? (
          <>
            <Spinner />
            Changing…
          </>
        ) : (
          "Change password"
        )}
      </button>
    </form>
  );
}
