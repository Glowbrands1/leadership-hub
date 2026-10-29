import { NextResponse } from "next/server";
import { hubAuthEnabled } from "@/lib/hub-auth";
import { createRequestClient, supabaseConfig } from "@/lib/salon/supabase.server";

/** Ends the session (POST only, same site) and returns to the sign-in page. */
export async function POST(request: Request) {
  const origin = new URL(request.url).origin;
  if (request.headers.get("origin") !== origin) return new NextResponse(null, { status: 403 });
  if (hubAuthEnabled(process.env)) {
    const supabase = await createRequestClient(supabaseConfig(process.env)!);
    await supabase.auth.signOut();
  }
  return NextResponse.redirect(new URL("/login", origin), 303);
}
