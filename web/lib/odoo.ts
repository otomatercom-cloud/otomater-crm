import "server-only";

const BASE = (process.env.ODOO_URL || "http://127.0.0.1:8069").replace(/\/$/, "");
const DB = process.env.ODOO_DB || "";

export class OdooError extends Error {
  expired = false;
  constructor(message: string, expired = false) {
    super(message);
    this.expired = expired;
  }
}

function pickMessage(err: any): { msg: string; expired: boolean } {
  const d = err?.data || {};
  const expired = /SessionExpired|AccessDenied/.test(d.name || "") && /session/i.test(d.message || d.name || "");
  let msg = d.message || err?.message || "Unexpected server error";
  if (typeof msg !== "string") msg = "Unexpected server error";
  return { msg, expired: expired || /SessionExpired/.test(d.name || "") };
}

export async function authenticate(login: string, password: string): Promise<{ sid: string; uid: number }> {
  if (!DB) throw new OdooError("Server is not configured (ODOO_DB missing).");
  const res = await fetch(`${BASE}/web/session/authenticate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", method: "call", params: { db: DB, login, password } }),
    cache: "no-store",
  });
  const json = await res.json().catch(() => null);
  if (!json || json.error || !json.result?.uid) throw new OdooError("Invalid login or password.");
  const setCookie: string[] = (res.headers as any).getSetCookie?.() || [];
  const raw = setCookie.find((c) => c.startsWith("session_id=")) || "";
  const sid = raw.split(";")[0].replace("session_id=", "");
  if (!sid) throw new OdooError("Could not start a session.");
  return { sid, uid: json.result.uid };
}

export async function callKw(sid: string, model: string, method: string, args: any[] = [], kwargs: any = {}) {
  const res = await fetch(`${BASE}/web/dataset/call_kw/${model}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: `session_id=${sid}` },
    body: JSON.stringify({ jsonrpc: "2.0", method: "call", params: { model, method, args, kwargs } }),
    cache: "no-store",
  });
  const json = await res.json().catch(() => null);
  if (!json) throw new OdooError("Odoo server did not respond correctly.", res.status === 401);
  if (json.error) {
    const { msg, expired } = pickMessage(json.error);
    throw new OdooError(msg, expired);
  }
  return json.result;
}

export async function destroySession(sid: string) {
  try {
    await fetch(`${BASE}/web/session/destroy`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: `session_id=${sid}` },
      body: JSON.stringify({ jsonrpc: "2.0", method: "call", params: {} }),
      cache: "no-store",
    });
  } catch {}
}
