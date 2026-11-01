"use client";

import { motion } from "motion/react";
import { useActionState, useState, type ReactNode } from "react";
import { signIn, type LoginState } from "./actions";

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(signIn, {});
  const [showPassword, setShowPassword] = useState(false);
  const invalid = state.error ? true : undefined;
  const describedBy = state.error ? "login-error" : undefined;
  // Focus is a black outline outside the control: a gold edge alone is too faint on white.
  const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black";
  const input =
    "h-full min-w-0 flex-1 bg-transparent text-base text-ink caret-black outline-none placeholder:text-[#6b6b6b] autofill:shadow-[inset_0_0_0_100px_white]";
  return (
    <form action={action} className="flex flex-col gap-5" data-testid="login-form">
      <input type="hidden" name="next" value={next} />
      <Field label="Email" htmlFor="login-email" icon={<MailIcon />}>
        <input
          id="login-email"
          name="email"
          type="email"
          autoComplete="username"
          required
          placeholder="name@suntancity.com"
          defaultValue={state.email}
          aria-invalid={invalid}
          aria-describedby={describedBy}
          className={input}
        />
      </Field>
      <Field
        label="Password"
        htmlFor="login-password"
        icon={<LockIcon />}
        trailing={
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
            aria-controls="login-password"
            className={`-mr-2 grid size-11 shrink-0 place-items-center rounded-lg text-[#6b6b6b] transition-colors hover:text-black ${focus}`}
          >
            {showPassword ? <EyeOffIcon /> : <EyeIcon />}
          </button>
        }
      >
        <input
          id="login-password"
          name="password"
          type={showPassword ? "text" : "password"}
          autoComplete="current-password"
          required
          placeholder="Enter your password"
          aria-invalid={invalid}
          aria-describedby={describedBy}
          className={input}
        />
      </Field>
      {state.error ? (
        <p id="login-error" role="alert" className="text-sm font-semibold text-red-700">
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
            Signing in…
          </>
        ) : (
          "Sign in"
        )}
      </button>
      {/* Accounts are invite-only and managed by an administrator, so a reset goes through them too. */}
      <details className="text-center text-sm text-[#333]">
        <summary className={`mx-auto inline-flex min-h-11 cursor-pointer list-none items-center rounded-md px-2 underline underline-offset-2 hover:text-black [&::-webkit-details-marker]:hidden ${focus}`}>
          Forgot password?
        </summary>
        <p className="text-[#555]">Ask a Leadership Hub administrator to reset it for you.</p>
      </details>
    </form>
  );
}

/** Label plus a rounded control that warms to gold while focused. */
export function Field({ label, htmlFor, icon, trailing, children }: { label: string; htmlFor: string; icon: ReactNode; trailing?: ReactNode; children: ReactNode }) {
  const [focused, setFocused] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={htmlFor} className="text-sm font-semibold">
        {label}
      </label>
      <motion.div
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        animate={{
          borderColor: focused ? "#0a0a0a" : "#d6d1c4",
          boxShadow: focused ? "0 0 0 4px rgba(217,185,62,0.32)" : "0 0 0 0px rgba(217,185,62,0)",
        }}
        transition={{ duration: 0.2 }}
        className="flex h-14 items-center gap-3 rounded-xl border-[1.5px] bg-white px-4 has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-black"
      >
        <motion.span aria-hidden="true" className="shrink-0" animate={{ color: focused ? "#0a0a0a" : "#8a867c", scale: focused ? 1.08 : 1 }} transition={{ duration: 0.2 }}>
          {icon}
        </motion.span>
        {children}
        {trailing}
      </motion.div>
    </div>
  );
}

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

const MailIcon = () => (
  <Icon>
    <rect x="3" y="5" width="18" height="14" rx="2.5" />
    <path d="m4 7 8 6 8-6" />
  </Icon>
);

export const LockIcon = () => (
  <Icon>
    <rect x="4.5" y="10.5" width="15" height="10" rx="2.5" />
    <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
  </Icon>
);

export const EyeIcon = () => (
  <Icon>
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
    <circle cx="12" cy="12" r="3" />
  </Icon>
);

export const EyeOffIcon = () => (
  <Icon>
    <path d="M10.6 5.6A9.7 9.7 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-2.6 3.4M6.5 7.2C3.9 8.9 2.5 12 2.5 12S6 18.5 12 18.5c1.8 0 3.3-.5 4.6-1.3" />
    <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
    <path d="m3 3 18 18" />
  </Icon>
);

export const Spinner = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" className="animate-spin motion-reduce:animate-none" aria-hidden="true">
    <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.3" strokeWidth="3" />
    <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
  </svg>
);
