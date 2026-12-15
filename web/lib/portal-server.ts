import "server-only";
import { cookies } from "next/headers";

const BASE = (process.env.ODOO_URL || "http://127.0.0.1:8069").replace(/\/$/, "");
export const PORTAL_COOKIE = "otm_portal";

export async function portalCall(action: string, token: string, data: any) {
  const key = process.env.PORTAL_KEY || "";
  if (!key) return { ok: false, error: "Portal is not configured (PORTAL_KEY missing)." };
  const res = await fetch(`${BASE}/otm/portal/${action}`, {
    method: "POST", headers: { "Content-Type": "application/json", "X-Portal-Key": key },
    body: JSON.stringify({ token, data }), cache: "no-store",
  });
  return (await res.json().catch(() => ({ ok: false, error: "Server did not respond." }))) as any;
}

export async function setPortalToken(token: string) {
  (await cookies()).set(PORTAL_COOKIE, token, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" && process.env.COOKIE_SECURE !== "false",
    path: "/", maxAge: 60 * 60 * 24 * 7,
  });
}
export async function getPortalToken() { return (await cookies()).get(PORTAL_COOKIE)?.value || ""; }
export async function clearPortalToken() { (await cookies()).delete(PORTAL_COOKIE); }
