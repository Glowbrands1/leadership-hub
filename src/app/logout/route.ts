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
    await supabase.auth.signOut();
  }
  // Relative, so it follows whichever host the browser used.
  return new NextResponse(null, { status: 303, headers: { location: "/login" } });
}
