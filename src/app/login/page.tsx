import type { Metadata } from "next";
import Image from "next/image";
import { Suspense } from "react";
import { safeNextPath } from "@/lib/hub-auth";
import { montserrat, oswald } from "../fonts";
import buffCitySoapLogo from "./brand/buff-city-soap-logo.png";
import sunTanCityLogo from "./brand/sun-tan-city-logo.png";
import { LoginForm } from "./LoginForm";
import { DrawLine, FadeIn, LoginMotion, RiseIn } from "./motion";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    // Full bleed: cancel the layout's <main> padding so the header runs edge to edge.
    <LoginMotion>
      <div
        className={`${montserrat.variable} ${oswald.variable} -mx-4 -my-6 flex flex-1 flex-col font-[family-name:var(--font-montserrat)] selection:bg-gold-head selection:text-black sm:-mx-8 sm:-my-7`}
      >
        <header className="overflow-hidden bg-black px-6 pt-10 pb-36 sm:pt-14 sm:pb-40">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-14 gap-y-7 lg:flex-nowrap">
            <div className="relative shrink-0">
              {/* Soft gold light behind the mark. */}
              <div aria-hidden="true" className="absolute -inset-20 rounded-full bg-[radial-gradient(closest-side,rgba(217,185,62,0.5),rgba(217,185,62,0.14)_55%,transparent)] blur-2xl" />
              <div
                aria-label="JB & Associates"
                role="img"
                className="relative flex size-32 flex-col items-center justify-center rounded-2xl border border-white/10 bg-black font-[family-name:var(--font-oswald)] leading-none text-white sm:size-[150px]"
              >
                <span className="text-[64px] tracking-tight sm:text-[72px]">JB</span>
                <span className="mt-1 text-lg sm:text-xl">&amp; ASSOC</span>
              </div>
            </div>
            <div className="flex flex-col items-center gap-5 lg:items-start">
              <p className="text-center text-[15px] leading-snug tracking-[0.18em] uppercase sm:text-xl lg:text-left lg:text-[27px]">
                <span className="block font-extrabold text-balance text-white">Inspiring confidence and</span>
                <span className="block font-medium text-balance text-gold-head">connection for over 20 years</span>
              </p>
              <span className="relative block h-0.5 w-24 lg:w-28">
                <DrawLine className="absolute inset-0 bg-gold-head" />
              </span>
            </div>
          </div>
        </header>

        <div className="flex flex-1 flex-col items-center bg-sand bg-[radial-gradient(70%_55%_at_50%_0%,rgba(217,185,62,0.16),transparent_70%),linear-gradient(180deg,#ece8dc,#e4dfcf)] px-4 pb-12">
          <RiseIn className="-mt-28 box-border flex w-full max-w-[480px] flex-col gap-6 rounded-2xl bg-white px-6 pt-10 pb-8 shadow-[0_1px_2px_rgba(0,0,0,0.06),0_30px_60px_-15px_rgba(0,0,0,0.28)] sm:-mt-32 sm:px-12 sm:pt-12 sm:pb-10">
            <div className="flex flex-col gap-3">
              <h1 className="text-[26px] font-extrabold tracking-[0.12em] text-balance uppercase sm:text-[27px]">Leadership Hub</h1>
              <p className="text-[15px] leading-relaxed text-[#555]">Access is by invitation. Ask a Leadership Hub administrator if you need an account.</p>
            </div>
            <Suspense fallback={null}>
              <Form searchParams={searchParams} />
            </Suspense>
          </RiseIn>

          {/* Logos copied unchanged from Ask Sunny (sun-tan-city-logo.ts) and Ask Bubbles (public/brand, white on the Tokyo brand colour). */}
          <FadeIn className="mt-14 flex items-center gap-3.5" delay={0.7}>
            <Image src={sunTanCityLogo} alt="Sun Tan City" className="h-14 w-auto rounded-lg" />
            <span className="flex h-14 items-center rounded-lg bg-[#66c9ba] px-3">
              <Image src={buffCitySoapLogo} alt="Buff City Soap" className="h-10 w-auto" />
            </span>
          </FadeIn>
        </div>
      </div>
    </LoginMotion>
  );
}

async function Form({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const { next } = await searchParams;
  return <LoginForm next={safeNextPath(Array.isArray(next) ? next[0] : next)} />;
}
