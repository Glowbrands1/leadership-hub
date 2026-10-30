import type { Metadata } from "next";
import Image from "next/image";
import { Suspense } from "react";
import { safeNextPath } from "@/lib/hub-auth";
import { montserrat, oswald } from "../fonts";
import buffCitySoapLogo from "./brand/buff-city-soap-logo.png";
import sunTanCityLogo from "./brand/sun-tan-city-logo.png";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    // Full bleed: cancel the layout's <main> padding so the band runs edge to edge.
    <div className={`${montserrat.variable} ${oswald.variable} -mx-4 -my-6 flex flex-1 flex-col font-[family-name:var(--font-montserrat)] selection:bg-gold-head selection:text-black sm:-mx-8 sm:-my-7`}>
      <header className="bg-[linear-gradient(90deg,#8b8e96_0%,#000_18%,#000_82%,#8b8e96_100%)] px-6 pt-10 pb-28 sm:pt-12 sm:pb-24">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center lg:flex-nowrap justify-center gap-x-10 gap-y-6">
          <div
            aria-label="JB & Associates"
            role="img"
            className="flex size-32 shrink-0 flex-col items-center justify-center border border-[#222] bg-black font-[family-name:var(--font-oswald)] leading-none text-white sm:size-[150px]"
          >
            <span className="text-[64px] tracking-tight sm:text-[72px]">JB</span>
            <span className="mt-1 text-lg sm:text-xl">&amp; ASSOC</span>
          </div>
          <span aria-hidden="true" className="relative hidden h-0.5 w-[86px] shrink-0 bg-gold lg:block">
            <span className="absolute -top-[2.5px] right-0 size-[7px] rounded-full bg-gold" />
          </span>
          <p className="text-center text-[15px] leading-snug tracking-[0.18em] uppercase sm:text-xl lg:text-left lg:text-[27px]">
            <span className="block text-balance font-extrabold text-white">Inspiring confidence and</span>
            <span className="block text-balance font-medium text-gold-head">connection for over 20 years</span>
          </p>
        </div>
      </header>

      <div className="flex flex-1 flex-col items-center bg-sand px-4 pb-10">
        <section className="-mt-20 box-border flex w-full max-w-[500px] flex-col gap-5 border-t-4 border-gold-head bg-white px-6 pt-10 pb-9 shadow-[0_10px_30px_rgba(0,0,0,0.12)] sm:-mt-[72px] sm:px-[46px]">
          <div className="flex flex-col gap-3">
            <h1 className="text-[27px] font-extrabold tracking-[0.12em] text-balance uppercase">Leadership Hub</h1>
            <p className="text-[15px] leading-relaxed text-[#555]">
              Access is by invitation. Ask a Leadership Hub administrator if you need an account.
            </p>
          </div>
          <Suspense fallback={null}>
            <Form searchParams={searchParams} />
          </Suspense>
        </section>

        {/* Logos copied unchanged from Ask Sunny (sun-tan-city-logo.ts) and Ask Bubbles (public/brand, white on the Tokyo brand colour). */}
        <div className="mt-16 flex items-center gap-3.5">
          <Image src={sunTanCityLogo} alt="Sun Tan City" className="h-14 w-auto" />
          <span className="flex h-14 items-center bg-[#66c9ba] px-3">
            <Image src={buffCitySoapLogo} alt="Buff City Soap" className="h-10 w-auto" />
          </span>
        </div>
      </div>
    </div>
  );
}

async function Form({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const { next } = await searchParams;
  return <LoginForm next={safeNextPath(Array.isArray(next) ? next[0] : next)} />;
}
