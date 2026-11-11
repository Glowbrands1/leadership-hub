import type { Metadata } from "next";
import Dictaphone from "@/components/Dictaphone";

export const metadata: Metadata = { title: "Speech demo" };

export default function SpeechDemoPage() {
  return (
    <section className="mx-auto mt-10 flex w-full max-w-md flex-col gap-4 rounded-2xl bg-white p-6 shadow-sm">
      <h1 className="text-xl font-bold">Speech demo</h1>
      <Dictaphone />
    </section>
  );
}
