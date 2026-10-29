import type { Metadata } from "next";
import { Suspense } from "react";
import { safeNextPath } from "@/lib/hub-auth";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <section className="mx-auto mt-10 flex w-full max-w-sm flex-col gap-4 rounded-2xl bg-white p-6 shadow-sm">
      <h1 className="text-xl font-bold">Sign in to the Leadership Hub</h1>
      <p className="text-sm text-muted">Access is by invitation. Ask a Leadership Hub administrator if you need an account.</p>
      <Suspense fallback={null}>
        <Form searchParams={searchParams} />
      </Suspense>
    </section>
  );
}

async function Form({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const { next } = await searchParams;
  return <LoginForm next={safeNextPath(Array.isArray(next) ? next[0] : next)} />;
}
