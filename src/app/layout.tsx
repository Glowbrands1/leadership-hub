import type { Metadata } from "next";
import { Suspense } from "react";
import { Sidebar } from "@/components/Sidebar";
import { NotificationBell } from "@/components/NotificationBell";
import { ChangePasswordLink } from "@/components/ChangePasswordLink";
import { SignOutForm } from "@/components/SignOutForm";
import { viewerIsManagerOnly } from "@/lib/access.server";
import { hubAuthEnabled } from "@/lib/hub-auth";
import { viewerMayReadReporting } from "@/lib/reporting/data.server";
import { reportingShow } from "@/lib/reporting/show";
import { fixtureMode } from "@/lib/meetings/data.server";
import { jetBrainsMono, publicSans } from "./fonts";
import "./globals.css";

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
  const managers = await viewerIsManagerOnly();
  // REPORTING_SHOW off (the default): the navigation is exactly as before.
  const showReporting = !managers && reporting && (await viewerMayReadReporting());
  return (
    <Sidebar
      footer={footer}
      mode={managers ? "managers" : "full"}
      passwordLink={account}
      bell={account ? <NotificationBell /> : undefined}
      showReporting={showReporting}
    />
  );
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${publicSans.variable} ${jetBrainsMono.variable} antialiased`}>
      <body>
        <div className="hub-shell flex min-h-screen flex-wrap items-stretch bg-sand text-ink">
          <Suspense fallback={<Sidebar mode="pending" />}>
            <Navigation />
          </Suspense>
          <main className="box-border flex min-w-0 flex-[999_1_600px] flex-col gap-5 px-4 py-6 sm:px-8 sm:py-7">
            {children}
          </main>
        </div>
      </body>
    </html>
  );
}
