import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import type { Database } from "@expense-tracker/shared";

/**
 * Refreshes the Supabase auth session for an incoming request.
 *
 * Server Components cannot write cookies, so the middleware is what keeps
 * tokens fresh: it reads the request cookies, lets the Supabase client rotate
 * them if needed, and writes the results onto the response.
 *
 * It is also where signed-out visitors are routed, before any page code runs:
 * `/` is rewritten to the public landing page (`/welcome`, static), every
 * other app route is redirected to `/login?next=…`. Doing this in the page
 * itself was too late — the route's `loading.tsx` skeleton had already
 * streamed with a 200, so crawlers and link previews saw a skeleton plus a
 * `<meta refresh>` instead of a redirect. The pages keep their own
 * `getClaims()` check as a second line of defence.
 */
export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });
  // Headers Supabase asks for when it rotates cookies (no-store etc.), kept
  // so a redirect or rewrite built below can carry them too.
  let sessionHeaders: Record<string, string> = {};

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY.",
    );
  }

  const supabase = createServerClient<Database>(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        // Mirror the new cookies onto the request so anything reading them
        // later in this pass sees the refreshed values...
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        // ...then rebuild the response so it carries that updated request,
        // and write the cookies onto it.
        supabaseResponse = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          supabaseResponse.cookies.set(name, value, options);
        }
        // Responses that set auth cookies must never be cached by a CDN or
        // reverse proxy, or one user's tokens could be served to another.
        sessionHeaders = headers;
        for (const [key, headerValue] of Object.entries(headers)) {
          supabaseResponse.headers.set(key, headerValue);
        }
      },
    },
  });

  // Touch the session so an expired access token gets refreshed (and written
  // back through setAll) before the response is committed. Do not remove.
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims);
  const { pathname, search } = request.nextUrl;

  const withSession = (response: NextResponse) =>
    copySession(supabaseResponse, sessionHeaders, response);

  // The landing page lives at `/` only; its real path is an implementation
  // detail, so a direct hit goes to the canonical URL.
  if (pathname === LANDING_PATH) {
    return withSession(NextResponse.redirect(new URL("/", request.url)));
  }

  if (signedIn || isPublicPath(pathname)) {
    // Return this response as-is. If you construct a new response elsewhere,
    // pass it through withSession or the refreshed session is dropped.
    return supabaseResponse;
  }

  if (pathname === "/") {
    return withSession(
      NextResponse.rewrite(new URL(LANDING_PATH, request.url), { request }),
    );
  }

  const login = new URL("/login", request.url);
  login.searchParams.set("next", `${pathname}${search}`);
  return withSession(NextResponse.redirect(login));
}

/** Copies the cookies and headers Supabase set onto another response. */
function copySession(
  from: NextResponse,
  headers: Record<string, string>,
  to: NextResponse,
) {
  for (const cookie of from.cookies.getAll()) {
    to.cookies.set(cookie);
  }
  for (const [key, headerValue] of Object.entries(headers)) {
    to.headers.set(key, headerValue);
  }
  return to;
}

/** Where `/` is rewritten for signed-out visitors (app/welcome/page.tsx). */
const LANDING_PATH = "/welcome";

/**
 * Routes a signed-out visitor may open. Everything else is the app and needs
 * a session — an allow-list, so a new route is private until listed here.
 */
const PUBLIC_PATHS = new Set([
  "/login",
  "/callback",
  "/offline",
  "/privacy",
  "/robots.txt",
  "/sitemap.xml",
]);

function isPublicPath(pathname: string) {
  return (
    PUBLIC_PATHS.has(pathname) ||
    pathname.startsWith("/.well-known/") ||
    // Next's dev overlay endpoints (stack frames, editor links).
    pathname.startsWith("/__nextjs")
  );
}
