import localFont from "next/font/local";

// The original page's typefaces, served from the repo so builds never depend on a font
// download. All three are under the SIL Open Font License 1.1; sources and licenses are
// listed in fonts/README.md.

export const barlow = localFont({
  src: [
    { path: "./fonts/Barlow-Medium-latin.woff2", weight: "500", style: "normal" },
    { path: "./fonts/Barlow-SemiBold-latin.woff2", weight: "600", style: "normal" },
    { path: "./fonts/Barlow-Bold-latin.woff2", weight: "700", style: "normal" },
  ],
  variable: "--stc-font-display",
  display: "swap",
});

export const sourceSans = localFont({
  src: [
    { path: "./fonts/SourceSans3VF-Upright.ttf.woff2", weight: "200 900", style: "normal" },
    { path: "./fonts/SourceSans3VF-Italic.ttf.woff2", weight: "200 900", style: "italic" },
  ],
  variable: "--stc-font-body",
  display: "swap",
});

export const plexMono = localFont({
  src: [
    { path: "./fonts/IBMPlexMono-Regular-Latin1.woff2", weight: "400", style: "normal" },
    { path: "./fonts/IBMPlexMono-Medium-Latin1.woff2", weight: "500", style: "normal" },
  ],
  variable: "--stc-font-mono",
  display: "swap",
});

export const salonFontVariables = `${barlow.variable} ${sourceSans.variable} ${plexMono.variable}`;
