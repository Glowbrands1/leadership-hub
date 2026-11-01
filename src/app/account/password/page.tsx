import type { Metadata } from "next";
import { PasswordForm } from "./PasswordForm";

export const metadata: Metadata = { title: "Change password" };

/** Open to everyone who is signed in, including meetings-only people (the proxy allows exactly this path). */
export default function ChangePasswordPage() {
  return (
    <section className="mx-auto mt-6 flex w-full max-w-[480px] flex-col gap-6 rounded-2xl bg-white px-6 py-8 shadow-[0_1px_2px_rgba(0,0,0,0.06),0_30px_60px_-15px_rgba(0,0,0,0.2)] sm:px-10 sm:py-10">
      <div className="flex flex-col gap-2">
        <h1 className="m-0 text-[24px] font-extrabold tracking-[0.1em] text-balance uppercase">Change password</h1>
        <p className="m-0 text-[15px] leading-relaxed text-[#555]">Enter your current password, then choose a new one.</p>
      </div>
      <PasswordForm />
    </section>
  );
}
