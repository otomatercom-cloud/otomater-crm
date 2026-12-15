import { NextResponse } from "next/server";
import { authenticate, callKw, OdooError } from "@/lib/odoo";
import { setSid } from "@/lib/session";

export async function POST(req: Request) {
  const { login, password } = await req.json().catch(() => ({}));
  if (!login || !password || typeof login !== "string" || typeof password !== "string") {
    return NextResponse.json({ ok: false, error: "Enter login and password." }, { status: 400 });
  }
  try {
    const { sid } = await authenticate(login.trim(), password);
    const me = await callKw(sid, "otm.api", "me", [], {});
    await setSid(sid);
    return NextResponse.json({ ok: true, data: me });
  } catch (e) {
    const msg = e instanceof OdooError ? e.message : "Login failed.";
    return NextResponse.json({ ok: false, error: msg }, { status: 401 });
  }
}
