import { NextRequest, NextResponse } from "next/server";
import { requireSignedIn } from "@/lib/server/guards";

export async function POST(req: NextRequest) {
  // Only signed-in people may use this endpoint: it spends the platform's AI credits.
  if (!(await requireSignedIn())) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  }
  try {
    const body = await req.json();
    // Never let a caller pick an oversized request or a non-Claude model.
    if (typeof body?.model !== "string" || !body.model.startsWith("claude-")) {
      return NextResponse.json({ error: "Unsupported model." }, { status: 400 });
    }
    body.max_tokens = Math.min(Number(body.max_tokens) || 1024, 4096);

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ error: "Missing API key" }, { status: 500 });
    }

    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify(body),
    });

    const data = await response.json();

    if (!response.ok) {
      console.error("Anthropic error:", data);
      return NextResponse.json({ error: data }, { status: response.status });
    }

    return NextResponse.json(data);
  } catch (err) {
    console.error("Route error:", err);
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}