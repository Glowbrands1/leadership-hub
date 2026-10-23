/**
 * Password prompt shown instead of Salon Details until the shared password is
 * entered. A plain form posting to /salon/unlock: it works without JavaScript and
 * adds none to the Hub.
 */
export function SalonUnlock({ failed, lockedOut, returnTo }: { failed: boolean; lockedOut: boolean; returnTo: string }) {
  return (
    <form method="post" action="/salon/unlock" className="soon-card unlock" data-testid="salon-unlock">
      <span className="tag">Password required</span>
      <h3>Salon Details</h3>
      <p>Salon Details holds confidential salon, lease and equipment information. Enter the Leadership Hub password to continue.</p>
      <input type="hidden" name="next" value={returnTo} />
      <label htmlFor="salon-password">Password</label>
      <div className="unlock-row">
        <input id="salon-password" name="password" type="password" autoComplete="current-password" required aria-describedby="salon-unlock-error" />
        <button type="submit">Open Salon Details</button>
      </div>
      <p id="salon-unlock-error" className="unlock-error" role="alert">
        {lockedOut ? "Too many attempts. Try again in 15 minutes." : failed ? "That password is not correct." : null}
      </p>
    </form>
  );
}
