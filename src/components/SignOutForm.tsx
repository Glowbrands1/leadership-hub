/** A plain POST to /logout, so it works without client JavaScript. */
export function SignOutForm({ className = "" }: { className?: string }) {
  return (
    <form action="/logout" method="post" className={className}>
      <button type="submit" className="rail-button min-h-10 rounded-xl border border-white/70 bg-white/60 ring-1 ring-white/60 shadow-[inset_0_1px_0_rgb(255_255_255/0.9)] hover:bg-white/85 px-4 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bronze">
        Sign out
      </button>
    </form>
  );
}
