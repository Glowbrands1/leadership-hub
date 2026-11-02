import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { AssistantBubble } from "@/components/AssistantBubble";
import { Sidebar } from "@/components/Sidebar";
import { jetBrainsMono, publicSans } from "./fonts";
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
        <div className="flex min-h-screen flex-wrap items-start text-ink">
          <Sidebar />
          <main id="main" className="box-border scroll-mt-6 flex min-w-0 flex-[999_1_600px] flex-col gap-5 px-4 py-6 sm:px-6 sm:py-7 lg:px-8">
            {children}
          </main>
        </div>
        <Suspense fallback={null}>
          <AssistantBubble />
        </Suspense>
      </body>
    </html>
  );
}
