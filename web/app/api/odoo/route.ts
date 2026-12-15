import { NextResponse } from "next/server";
import { callKw, OdooError } from "@/lib/odoo";
import { clearSid, getSid } from "@/lib/session";

// Only these gateway methods of the Odoo model `otm.api` can be reached from the browser.
const ACTIONS = new Set([
  "me", "search_read", "read", "create", "write", "unlink", "name_search", "fields_meta",
  "call", "attachments", "attachment_data",
]);

// Gateway methods that share a name with core ORM methods are exposed as api_* in Odoo.
const METHOD: Record<string, string> = {
  search_read: "api_search_read", read: "api_read", create: "api_create", write: "api_write", unlink: "api_unlink", name_search: "api_name_search",
};

export async function POST(req: Request) {
  const sid = await getSid();
  if (!sid) return NextResponse.json({ ok: false, error: "Not signed in.", code: "session" }, { status: 401 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body.action !== "string" || !ACTIONS.has(body.action)) {
    return NextResponse.json({ ok: false, error: "Unknown action." }, { status: 400 });
  }
  const params = body.params && typeof body.params === "object" ? body.params : {};
  try {
    const data = await callKw(sid, "otm.api", METHOD[body.action] || body.action, [], params);
    return NextResponse.json({ ok: true, data });
  } catch (e) {
    if (e instanceof OdooError && e.expired) {
      await clearSid();
      return NextResponse.json({ ok: false, error: "Session expired.", code: "session" }, { status: 401 });
    }
    const msg = e instanceof OdooError ? e.message : "Request failed.";
    return NextResponse.json({ ok: false, error: msg }, { status: 400 });
  }
}
