import Link from "next/link";

/** Everyone signed in can change their own password (also meetings-only people). */
export function ChangePasswordLink({ className = "" }: { className?: string }) {
  return (
    <Link
      href="/account/password"
      className={`rail-button flex min-h-10 items-center justify-center rounded-xl border border-white/70 bg-white/60 ring-1 ring-white/60 shadow-[inset_0_1px_0_rgb(255_255_255/0.9)] hover:bg-white/85 px-3.5 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bronze ${className}`}
    >
      Change password
    </Link>
  );
}
