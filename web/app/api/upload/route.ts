import { NextResponse } from "next/server";
import { callKw, OdooError } from "@/lib/odoo";
import { getSid } from "@/lib/session";

const MAX = 10 * 1024 * 1024;

export async function POST(req: Request) {
  const sid = await getSid();
  if (!sid) return NextResponse.json({ ok: false, error: "Not signed in.", code: "session" }, { status: 401 });
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  const model = String(form?.get("model") || "");
  const resId = Number(form?.get("res_id") || 0);
  if (!(file instanceof File) || !model || !resId) {
    return NextResponse.json({ ok: false, error: "Invalid upload." }, { status: 400 });
  }
  if (file.size > MAX) return NextResponse.json({ ok: false, error: "File too large (max 10 MB)." }, { status: 413 });
  const data = Buffer.from(await file.arrayBuffer()).toString("base64");
  try {
    const r = await callKw(sid, "otm.api", "attach", [], { model, res_id: resId, filename: file.name, data });
    return NextResponse.json({ ok: true, data: r });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof OdooError ? e.message : "Upload failed." }, { status: 400 });
  }
}
