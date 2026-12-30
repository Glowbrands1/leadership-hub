import Link from "next/link";

/** Everyone signed in can change their own password (also meetings-only people). */
export function ChangePasswordLink({ className = "" }: { className?: string }) {
  return (
    <Link
      href="/account/password"
      className={`flex min-h-11 items-center justify-center rounded-full border border-white bg-white/50 hover:bg-white/85 px-3.5 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bronze ${className}`}
    >
      Change password
    </Link>
  );
}
