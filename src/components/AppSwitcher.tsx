import { APP_LINKS, type AppLink } from "@/lib/app-links";

/**
 * The slim links to the other apps in the meeting page's top bar (the full "Switch app" menu is AppSwitchMenu in the
 * sidebar footer). Links only: each app keeps its own sign-in and data, and the links open in the same tab.
 * Only from tablet width up: on a phone they would crowd the bar.
 */
export function AppSwitcher({ links = APP_LINKS }: { links?: AppLink[] }) {
  return (
    <nav aria-label="Switch app" className="hidden items-center gap-3 text-xs sm:flex">
      {links
        .filter((app) => !app.current)
        .map((app) => (
          <a key={app.id} href={app.href} className="inline-flex min-h-9 items-center font-semibold whitespace-nowrap text-paper hover:text-gold-hover">
            {app.label}
          </a>
        ))}
    </nav>
  );
}
