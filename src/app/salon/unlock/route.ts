import { NextResponse, type NextRequest } from "next/server";
import { isSalonV2Enabled } from "@/lib/salon/feature-flag";
import { GATE_COOKIE, GATE_MAX_AGE, handleUnlock } from "@/lib/salon/gate.server";

/** Receives the Salon Details password form; see handleUnlock. */
export async function POST(request: NextRequest) {
  if (!isSalonV2Enabled()) return new NextResponse(null, { status: 404 });
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const sameOrigin = !origin || (URL.canParse(origin) && new URL(origin).host === host);
  const result = await handleUnlock(await request.formData(), sameOrigin, process.env);
  if (result.status === 403) return new NextResponse(null, { status: 403 });
  const response = NextResponse.redirect(new URL(result.location!, request.url), 303);
  if (result.token) {
    response.cookies.set(GATE_COOKIE, result.token, {
      httpOnly: true,
      secure: process.env.VERCEL === "1",
      sameSite: "lax",
      path: "/salon",
      maxAge: GATE_MAX_AGE,
    });
  }
  return response;
}
