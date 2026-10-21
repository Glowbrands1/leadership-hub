import type { Metadata } from "next";
import { L10View } from "./L10View";

export const metadata: Metadata = { title: "L10 Meeting" };

export default function L10Page() {
  return <L10View />;
}
