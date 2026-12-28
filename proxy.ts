import { type NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import {
  guestProbeCookie,
  guestRegex,
  secureSessionCookie,
} from "./lib/constants";

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  /*
   * Playwright starts the dev server and requires a 200 status to
   * begin the tests, so this ensures that the tests can start
   */
  if (pathname.startsWith("/ping")) {
    return new Response("pong", { status: 200 });
  }

  if (pathname === "/welcome" || pathname.startsWith("/api/auth")) {
    return NextResponse.next();
  }

  // Link checkers only need the status and headers. Don't open a guest session.
  if (pathname === "/" && request.method === "HEAD") {
    return NextResponse.rewrite(new URL("/welcome", request.url));
  }

  const token = await getToken({
    req: request,
    secret: process.env.AUTH_SECRET,
    secureCookie: secureSessionCookie,
  });

  if (!token) {
    const redirectUrl = encodeURIComponent(pathname + request.nextUrl.search);

    const response = NextResponse.redirect(
      new URL(`/api/auth/guest?redirectUrl=${redirectUrl}`, request.url)
    );
    // Reuse the first redirect to check whether the browser keeps cookies.
    // This marker carries no identity and never grants access.
    response.cookies.set(guestProbeCookie, "1", {
      httpOnly: true,
      maxAge: 60,
      path: "/api/auth/guest",
      sameSite: "lax",
      secure: secureSessionCookie,
    });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }

  const isGuest = guestRegex.test(token?.email ?? "");

  if (token && !isGuest && ["/login", "/register"].includes(pathname)) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/",
    "/chat/:id",
    "/api/:path*",
    "/login",
    "/register",

    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico, sitemap.xml, robots.txt (metadata files)
     */
    "/((?!_next/static|_next/image|favicon.ico|icon.svg|opengraph-image|twitter-image|sitemap.xml|robots.txt).*)",
  ],
};
