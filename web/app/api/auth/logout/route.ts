import { NextResponse } from "next/server";
import { destroySession } from "@/lib/odoo";
import { clearSid, getSid } from "@/lib/session";

export async function POST() {
  const sid = await getSid();
  if (sid) await destroySession(sid);
  await clearSid();
  return NextResponse.json({ ok: true });
}
