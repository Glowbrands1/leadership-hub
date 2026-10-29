import type { Metadata } from "next";
import { Sidebar } from "@/components/Sidebar";
import { SignOutForm } from "@/components/SignOutForm";
import { hubAuthEnabled } from "@/lib/hub-auth";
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

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${publicSans.variable} ${jetBrainsMono.variable} antialiased`}>
      <body>
        <div className="flex min-h-screen flex-wrap items-stretch bg-sand text-ink">
          <Sidebar footer={hubAuthEnabled(process.env) ? <SignOutForm /> : null} />
          <main className="box-border flex min-w-0 flex-[999_1_600px] flex-col gap-5 px-4 py-6 sm:px-8 sm:py-7">
            {children}
          </main>
        </div>
      </body>
    </html>
  );
}
