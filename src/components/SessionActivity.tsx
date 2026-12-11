"use client";

import { useEffect } from "react";
import { createClient } from "@/lib/supabase";
import { hasActiveCookie, hasAuthCookie, markSessionActive } from "@/lib/sessionActivity";

// Keeps the 10-minute session window alive while the app is open and visible, and signs the person
// out if they come back to a tab that sat hidden for longer than the window.
export default function SessionActivity() {
  useEffect(() => {
    const supabase = createClient();

    async function expire() {
      await supabase.auth.signOut();
      window.location.assign("/login?reason=expired");
    }

    function beat() {
      if (document.visibilityState !== "visible" || !hasAuthCookie()) return;
      if (hasActiveCookie()) markSessionActive();
      else void expire();
    }

    const timer = window.setInterval(beat, 60_000);
    document.addEventListener("visibilitychange", beat);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", beat);
    };
  }, []);

  return null;
}
