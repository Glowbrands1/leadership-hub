import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { AssistantBubble } from "@/components/AssistantBubble";
import { CalendarPanel } from "@/app/meetings/calendar/CalendarPanel";
import { Sidebar } from "@/components/Sidebar";
import { NotificationBell } from "@/components/NotificationBell";
import { ChangePasswordLink } from "@/components/ChangePasswordLink";
import { SignOutForm } from "@/components/SignOutForm";
import { viewerBrainAccess } from "@/lib/brain/data.server";
import { viewerAccountId, viewerIsAdmin, viewerNavMode } from "@/lib/access.server";
import { hubAuthEnabled } from "@/lib/hub-auth";
import { viewerMayReadReporting } from "@/lib/reporting/data.server";
import { reportingShow } from "@/lib/reporting/show";
import { fixtureMode } from "@/lib/meetings/data.server";
import { peoplePageOn } from "@/lib/people/types";
import { jetBrainsMono, publicSans } from "./fonts";
import { CursorGlow } from "@/components/CursorGlow";
import "./globals.css";

export const viewport: Viewport = { themeColor: "#f1eee3" };

export const metadata: Metadata = {
  title: {
    default: "Leadership Hub · JB & Associates",
    template: "%s · Leadership Hub",
  },
  description: "Leadership dashboard for JB & Associates: L10, business plan, org chart, salons, leases and financials.",
  robots: { index: false, follow: false },
};

/**
 * The navigation. Only a signed-in (or fixture) viewer can be meetings-only, and that is known at
 * request time; with sign-in off nothing dynamic is read, so the page stays prerendered.
 */
/** The Calendar panel docked on the right, for signed-in people only (it reads their own calendar). */
async function CalendarPanelSlot() {
  if (!hubAuthEnabled(process.env) && !fixtureMode()) return null;
  // Salon-only people have no L10s. The panel is the calendar, so it stays off for them.
  if ((await viewerNavMode()) === "salon") return null;
  const id = await viewerAccountId();
  return id ? <CalendarPanel userKey={id} /> : null;
}

async function Navigation() {
  const auth = hubAuthEnabled(process.env);
  // Signed-in people (or the synthetic fixture viewer) get account links in the sidebar footer.
  const account = auth || fixtureMode();
  const footer = account ? (
    <>
      <ChangePasswordLink />
      {auth ? <SignOutForm /> : null}
    </>
  ) : null;
  const reporting = reportingShow(process.env);
  if (!account && !reporting) return <Sidebar footer={footer} />;
  const mode = await viewerNavMode();
  // REPORTING_SHOW off (the default): the navigation is exactly as before. Limited people never see Reporting.
  const showReporting = mode === "full" && reporting && (await viewerMayReadReporting());
  const showPeople = mode === "full" && peoplePageOn(process.env) && (await viewerIsAdmin());
  const brain = await viewerBrainAccess();
  return (
    <Sidebar
      footer={footer}
      mode={mode}
      passwordLink={account}
      bell={account ? <NotificationBell /> : undefined}
      showReporting={showReporting}
      showPeople={showPeople}
      showBrain={brain.manage}
      showApprovals={brain.approve}
    />
  );
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${publicSans.variable} ${jetBrainsMono.variable} antialiased`}>
      <body>
        <a
          href="#main"
          className="sr-only z-50 rounded-xl bg-ink px-4 py-3 text-sm font-semibold text-gold-head focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:px-4 focus:py-3"
        >
          Skip to content
        </a>
        <CursorGlow />
        <div className="hub-shell relative z-[1] flex min-h-screen flex-wrap content-start items-start text-ink">
          <Suspense fallback={<Sidebar mode="pending" />}>
            <Navigation />
          </Suspense>
          <main id="main" className="box-border scroll-mt-6 flex min-w-0 flex-[999_1_600px] flex-col gap-5 px-4 py-6 sm:px-6 sm:py-7 lg:px-8 lg:pb-24 max-[847px]:scroll-mt-16 max-[847px]:pb-24">
            {children}
          </main>
        </div>
        <Suspense fallback={null}>
          <AssistantBubble />
        </Suspense>
        <Suspense fallback={null}>
          <CalendarPanelSlot />
        </Suspense>
      </body>
    </html>
  );
}
