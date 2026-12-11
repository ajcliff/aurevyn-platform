import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { isFounderUser } from "@/lib/founder";
import { ACTIVE_COOKIE, AUTH_COOKIE_PATTERN, SESSION_WINDOW_SECONDS } from "@/lib/sessionActivity";

const PUBLIC_ROUTES = ["/", "/pricing", "/download", "/login", "/register", "/join", "/forgot-password", "/reset-password", "/api/team/accept-invite", "/terms", "/privacy", "/contact", "/api/paystack/webhook", "/api/cron", "/email"];
function isPublicRoute(pathname: string): boolean {
  if (pathname === "/") return true;
  return PUBLIC_ROUTES.slice(1).some(
    (route) => pathname === route || pathname.startsWith(route + "/")
  );
}
export async function proxy(req: NextRequest) {
  const res = NextResponse.next();
  const pathname = req.nextUrl.pathname;

  // ---- 10-minute session window ----
  // Login cookies without the short-lived "av_active" cookie means the app was closed for longer than
  // the window: wipe the login and ask for the password again. The cookie is refreshed on every request
  // and by the page itself while the app is open (see src/components/SessionActivity.tsx).
  const hasLogin = req.cookies.getAll().some((c) => AUTH_COOKIE_PATTERN.test(c.name));
  const isActive = !!req.cookies.get(ACTIVE_COOKIE)?.value;
  if (hasLogin && !isActive && !pathname.startsWith("/reset-password")) {
    let out: NextResponse;
    if (isPublicRoute(pathname)) {
      const desktopHome = pathname === "/" && req.headers.get("user-agent")?.includes("AurevynDesktop");
      out = desktopHome ? NextResponse.redirect(new URL("/login?reason=expired", req.url)) : NextResponse.next();
    } else if (pathname.startsWith("/api")) {
      out = NextResponse.json({ error: "session_expired" }, { status: 401 });
    } else {
      out = NextResponse.redirect(new URL("/login?reason=expired", req.url));
    }
    req.cookies.getAll().forEach((c) => {
      if (AUTH_COOKIE_PATTERN.test(c.name)) out.cookies.set(c.name, "", { maxAge: 0, path: "/" });
    });
    return out;
  }
  if (hasLogin && isActive) {
    res.cookies.set(ACTIVE_COOKIE, "1", {
      maxAge: SESSION_WINDOW_SECONDS,
      path: "/",
      sameSite: "lax",
      secure: req.nextUrl.protocol === "https:",
    });
  }

  // The installed desktop app is a workspace, not the marketing site: open on login
  // (the login page forwards people who are already signed in)
  if (pathname === "/" && req.headers.get("user-agent")?.includes("AurevynDesktop")) {
    return NextResponse.redirect(new URL("/login", req.url));
  }

  // Allow public routes
  if (isPublicRoute(pathname)) {
    return res;
  }

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return req.cookies.getAll();
        },
        setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
          // Keep the cookie options; the 10-minute window above decides how long a closed app stays signed in
          cookiesToSet.forEach(({ name, value, options }) => {
            res.cookies.set(name, value, options);
          });
        },
      },
    }
  );

  // Get session
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // 🚫 Not logged in → redirect to login
  if (!user) {
    return NextResponse.redirect(new URL("/login", req.url));
  }

  // A team member given a temporary password must choose their own before using anything else
  if (user.user_metadata?.must_change_password && !pathname.startsWith("/api") && !pathname.startsWith("/change-password")) {
    return NextResponse.redirect(new URL("/change-password", req.url));
  }

  const isFounder = await isFounderUser(supabase, user);

  // Two-factor is mandatory for the founder: no founder pages or APIs until the code is entered
  if (isFounder && !pathname.startsWith("/account/security")) {
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal && aal.currentLevel !== "aal2") {
      if (pathname.startsWith("/api")) {
        return NextResponse.json({ error: "mfa_required" }, { status: 401 });
      }
      // No authenticator yet → set one up; has one → enter the code at login
      const target = aal.nextLevel === "aal2" ? "/login" : "/account/security?required=1";
      return NextResponse.redirect(new URL(target, req.url));
    }
  }

  const isDashboardRoute = pathname.startsWith("/dashboard");
  const isOrgRoute = pathname.startsWith("/org");

  // =========================
  // 1. FOUNDER SPACE RULES
  // =========================
  if (isDashboardRoute) {
    if (!isFounder) {
      // Not founder → redirect to org space
      const { data: orgUser } = await supabase
        .from("org_users")
        .select("org_id")
        .eq("user_id", user.id)
        .single();

      if (!orgUser?.org_id) {
        return NextResponse.redirect(new URL("/login", req.url));
      }

      return NextResponse.redirect(new URL(`/org/${orgUser.org_id}`, req.url));
    }

    return res;
  }

  // =========================
  // 2. ORG SPACE RULES
  // =========================
  if (isOrgRoute) {
    const orgIdFromPath = pathname.split("/")[2];

    // Founder can view any org without needing org_users membership
    if (isFounder) {
      return res;
    }

    const { data: membership } = await supabase
      .from("org_users")
      .select("org_id")
      .eq("user_id", user.id)
      .eq("org_id", orgIdFromPath)
      .single();

    if (!membership) {
      return NextResponse.redirect(new URL("/login", req.url));
    }

    return res;
  }

  // =========================
  // 3. DEFAULT PROTECTION
  // =========================
  return res;
}

// Apply middleware only to app routes
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|sw.js|offline.html|pwa-.*\\.png|apple-touch-icon.png|icon.png|logo.png).*)"],
};