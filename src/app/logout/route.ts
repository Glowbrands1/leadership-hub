import { NextResponse } from "next/server";
import { hubAuthEnabled, sameSiteRequest } from "@/lib/hub-auth";
import { createRequestClient, supabaseConfig } from "@/lib/salon/supabase.server";

/** Ends the session (POST only, from this site) and returns to the sign-in page. */
export async function POST(request: Request) {
  if (!sameSiteRequest(request.headers)) {
    return new NextResponse("Sign-out was refused because the request did not come from the Leadership Hub. Use the Sign out button on the Hub.", {
      status: 403,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }
  if (hubAuthEnabled(process.env)) {
    const supabase = await createRequestClient(supabaseConfig(process.env)!);
    // This browser only. The default ("global") also ended the person's sessions on their phone and other browsers.
    await supabase.auth.signOut({ scope: "local" });
  }
  // Relative, so it follows whichever host the browser used.
  return new NextResponse(null, { status: 303, headers: { location: "/login" } });
}
