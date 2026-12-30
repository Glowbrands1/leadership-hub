/** A plain POST to /logout, so it works without client JavaScript. */
export function SignOutForm({ className = "" }: { className?: string }) {
  return (
    <form action="/logout" method="post" className={className}>
      <button type="submit" className="min-h-11 w-full rounded-full border border-white bg-white/50 hover:bg-white/85 px-4 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bronze">
        Sign out
      </button>
    </form>
  );
}
