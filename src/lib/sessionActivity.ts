// Session window: a signed-in person stays signed in while the app is open, and for
// SESSION_WINDOW_SECONDS after it is closed. After that the next visit asks for a password again.
//
// How it works: a small "av_active" cookie is refreshed while the app is open and expires on its own
// when the app is closed. src/proxy.ts signs the person out if their login cookies exist but this one
// is gone, so the rule is enforced on the server, not just in the browser.
export const ACTIVE_COOKIE = "av_active";
export const SESSION_WINDOW_SECONDS = 10 * 60;
export const AUTH_COOKIE_PATTERN = /^sb-.+-(auth-token(\.\d+)?|code-verifier)$/;

// Browser only. Call right after any successful sign-in or sign-up, and on a timer while the app is open.
export function markSessionActive(): void {
  if (typeof document === "undefined") return;
  const secure = typeof location !== "undefined" && location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${ACTIVE_COOKIE}=1; Max-Age=${SESSION_WINDOW_SECONDS}; Path=/; SameSite=Lax${secure}`;
}

export function hasAuthCookie(): boolean {
  if (typeof document === "undefined") return false;
  return document.cookie.split("; ").some((c) => AUTH_COOKIE_PATTERN.test(c.split("=")[0]));
}

export function hasActiveCookie(): boolean {
  if (typeof document === "undefined") return false;
  return document.cookie.split("; ").some((c) => c.startsWith(`${ACTIVE_COOKIE}=`));
}
