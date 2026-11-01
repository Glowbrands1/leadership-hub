import type { Metadata } from "next";
import { permanentRedirect } from "next/navigation";

export const metadata: Metadata = { title: "L10 Meeting" };

/**
 * The original placeholder L10 page (starter data in the browser) was replaced by Meetings. Old links and bookmarks
 * go there. L10View and its tests stay in the repository, unused.
 */
export default function L10Page() {
  permanentRedirect("/meetings");
}
