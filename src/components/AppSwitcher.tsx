import Link from "next/link";
import { APP_LINKS, type AppLink } from "@/lib/app-links";
import { cx } from "./ui";

/**
 * Switch between Leadership Hub, Ask Sunny and Ask Bubbles. Links only: each app keeps its own sign-in and data, and the
 * links open in the same tab. The app you are in is highlighted and marked as the current page.
 */
export function AppSwitcher({ links = APP_LINKS }: { links?: AppLink[] }) {
  return (
    <nav aria-label="Switch app" className="flex flex-col gap-0.5 rounded-lg border border-nav-border p-1 text-xs max-[847px]:flex-row">
      {links.map((app) => {
        const className = cx(
          "flex min-h-9 flex-1 items-center justify-center rounded-md px-2 text-center whitespace-nowrap transition-colors",
          app.current ? "bg-nav-active font-bold text-white" : "font-medium hover:text-gold-hover",
        );
        return app.current ? (
          <Link key={app.id} href={app.href} aria-current="page" className={className}>
            {app.label}
          </Link>
        ) : (
          <a key={app.id} href={app.href} className={className}>
            {app.label}
          </a>
        );
      })}
    </nav>
  );
}
