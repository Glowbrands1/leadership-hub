import Link from "next/link";

/** Everyone signed in can change their own password (also meetings-only people). */
export function ChangePasswordLink({ className = "" }: { className?: string }) {
  return (
    <Link
      href="/account/password"
      className={`flex min-h-11 items-center justify-center rounded-lg border border-nav-border px-3.5 text-sm font-semibold transition hover:border-gold-hover hover:text-gold-hover ${className}`}
    >
      Change password
    </Link>
  );
}
