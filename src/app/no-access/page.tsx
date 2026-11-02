import type { Metadata } from "next";
import { SignOutForm } from "@/components/SignOutForm";

export const metadata: Metadata = { title: "No access" };

export default function NoAccessPage() {
  return (
    <section className="mx-auto mt-10 flex w-full max-w-md flex-col gap-4 rounded-2xl bg-white p-6 shadow-sm" data-testid="no-access">
      <h1 className="text-xl font-bold">No access</h1>
      <p className="text-sm text-muted">
        You are signed in, but your account has not been given access to the Leadership Hub (or its access has expired). Ask a Leadership Hub
        administrator to grant it.
      </p>
      <SignOutForm />
    </section>
  );
}
