import { NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import { signIn } from "@/app/(auth)/auth";
import { secureSessionCookie } from "@/lib/constants";

export async function GET(request: Request) {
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

  return signIn("guest", { redirect: true, redirectTo: redirectUrl });
}
