import { NextResponse } from "next/server";
import { verifyHost } from "./auth";
import { ensureInit, ValidationError } from "./game";

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "cache-control": "no-store" } });
}

export async function readJson(req: Request, maxBytes = 200_000): Promise<Record<string, unknown>> {
  const text = await req.text();
  if (text.length > maxBytes) throw new ValidationError("הבקשה גדולה מדי");
  try {
    const v = JSON.parse(text || "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    throw new ValidationError("JSON לא תקין");
  }
}

type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;

/** Wraps a route: initializes the DB, optionally checks the host PIN, maps errors to JSON. */
export function route(handler: Handler, opts: { host?: boolean } = {}): Handler {
  return async (req, ctx) => {
    try {
      await ensureInit();
      if (opts.host) {
        const auth = await verifyHost(req);
        if (!auth.ok) return json({ error: auth.error }, auth.status);
      }
      return await handler(req, ctx);
    } catch (e) {
      if (e instanceof ValidationError) return json({ error: e.message }, 400);
      console.error("route error", e instanceof Error ? e.message : "unknown");
      return json({ error: "שגיאת שרת" }, 500);
    }
  };
}
