import { Figtree, Poppins, JetBrains_Mono, Montserrat, Oswald, Public_Sans } from "next/font/google";

// Same families and weights the design loads from Google Fonts.
export const publicSans = Public_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-public-sans",
  display: "swap",
});

export const jetBrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: "500",
  variable: "--font-jetbrains-mono",
  display: "swap",
});

// Sign-in page only: the wide brand headings and the condensed "JB" mark.
export const montserrat = Montserrat({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-montserrat",
  display: "swap",
});

export const oswald = Oswald({
  subsets: ["latin"],
  weight: "700",
  variable: "--font-oswald",
  display: "swap",
});

export const figtree = Figtree({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--fa", display: "swap" });

export const poppins = Poppins({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--fp", display: "swap" });
