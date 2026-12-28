import { type NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import { signIn } from "@/app/(auth)/auth";
import { guestProbeCookie, secureSessionCookie } from "@/lib/constants";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  // Only accept a local path. The proxy's internal host may differ from the
  // public origin (e.g. a preview deployment or a local reverse proxy).
  const path = searchParams.get("redirectUrl");
  const redirectUrl =
    path?.startsWith("/") && !path.startsWith("//") && !path.includes("\\")
      ? path
      : "/";

  const token = await getToken({
    req: request,
    secret: process.env.AUTH_SECRET,
    secureCookie: secureSessionCookie,
  });

  if (token) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  // A cookie-less client would otherwise create a user on every round trip.
  // Direct visits without a return path start the normal flow at the home page.
  if (!request.cookies.has(guestProbeCookie)) {
    return NextResponse.redirect(
      new URL(path ? "/welcome" : "/", request.url),
      {
        headers: { "Cache-Control": "private, no-store" },
      }
    );
  }

  return signIn("guest", { redirect: true, redirectTo: redirectUrl });
}
