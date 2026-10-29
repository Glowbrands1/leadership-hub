/** A plain POST to /logout, so it works without client JavaScript. */
export function SignOutForm({ className = "" }: { className?: string }) {
  return (
    <form action="/logout" method="post" className={className}>
      <button type="submit" className="min-h-11 rounded-lg border border-line px-4 text-sm font-semibold">
        Sign out
      </button>
    </form>
  );
}
