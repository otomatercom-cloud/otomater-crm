import { NextResponse } from "next/server";
import { clearPortalToken, getPortalToken, portalCall, setPortalToken } from "@/lib/portal-server";

const ACTIONS = new Set(["login", "logout", "overview", "tickets", "ticket", "ticket_create", "ticket_reply", "attachment", "change_password"]);

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (!body || typeof body.action !== "string" || !ACTIONS.has(body.action)) return NextResponse.json({ ok: false, error: "Unknown request." }, { status: 400 });
  const params = body.params && typeof body.params === "object" ? body.params : {};
  if (body.action === "logout") { await clearPortalToken(); return NextResponse.json({ ok: true }); }
  if (body.action === "login") {
    const r = await portalCall("login", "", { code: params.code, password: params.password });
    if (!r.ok) return NextResponse.json({ ok: false, error: r.error || "Login failed." }, { status: 401 });
    await setPortalToken(r.data.token);
    return NextResponse.json({ ok: true });
  }
  const token = await getPortalToken();
  if (!token) return NextResponse.json({ ok: false, error: "Please sign in.", code: "session" }, { status: 401 });
  const r = await portalCall(body.action, token, params);
  if (!r.ok) {
    if (r.auth) { await clearPortalToken(); return NextResponse.json({ ok: false, error: r.error, code: "session" }, { status: 401 }); }
    return NextResponse.json({ ok: false, error: r.error || "Request failed." }, { status: 400 });
  }
  if (body.action === "change_password" && r.data?.token) { await setPortalToken(r.data.token); return NextResponse.json({ ok: true, data: true }); }
  return NextResponse.json({ ok: true, data: r.data });
}
