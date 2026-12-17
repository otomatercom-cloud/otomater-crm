"use client";

export class ApiError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

export async function odoo<T = any>(action: string, params: Record<string, any> = {}): Promise<T> {
  const res = await fetch("/api/odoo", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, params }),
  });
  const json = await res.json().catch(() => ({ ok: false, error: "Network error" }));
  if (!json.ok) {
    if (json.code === "session" && typeof window !== "undefined") window.location.href = "/login";
    throw new ApiError(json.error || "Request failed", json.code);
  }
  return json.data as T;
}

export const searchRead = (model: string, domain: any[] = [], fields: string[] = ["display_name"], offset = 0, limit = 40, order?: string) =>
  odoo<{ total: number; records: any[] }>("search_read", { model, domain, fields, offset, limit, order });
export const readRec = (model: string, res_id: number, fields?: string[]) => odoo<any>("read", { model, res_id, fields });
export const createRec = (model: string, vals: any, context?: any) => odoo<{ id: number }>("create", { model, vals, context });
export const writeRec = (model: string, res_id: number, vals: any) => odoo("write", { model, res_id, vals });
export const unlinkRec = (model: string, res_id: number) => odoo("unlink", { model, res_id });
export const nameSearch = (model: string, term: string, domain: any[] = []) => odoo<[number, string][]>("name_search", { model, term, domain });
export const callMethod = (model: string, res_id: number | false, method: string, args: any[] = [], kwargs: any = {}) =>
  odoo<any>("call", { model, res_id, method, args, kwargs });

export async function uploadFile(model: string, resId: number, file: File) {
  const fd = new FormData();
  fd.append("file", file);
  fd.append("model", model);
  fd.append("res_id", String(resId));
  const res = await fetch("/api/upload", { method: "POST", body: fd });
  const json = await res.json().catch(() => ({ ok: false, error: "Upload failed" }));
  if (!json.ok) throw new ApiError(json.error || "Upload failed", json.code);
  return json.data as { id: number; name: string };
}

export function downloadBase64(filename: string, data: string, mime = "application/octet-stream") {
  const bin = atob(data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const m2oId = (v: any) => (Array.isArray(v) ? v[0] : v || false);
export const m2oName = (v: any) => (Array.isArray(v) ? v[1] : "");
export const money = (v: any, cur = "") => `${cur ? cur + " " : ""}${Number(v || 0).toLocaleString("en-IN", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`;
export const fmtDate = (v: any) => (v ? String(v).slice(0, 10) : "");
export const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

/** Open a base64 PDF in a new tab (falls back to download if the popup is blocked). */
export function openBase64Pdf(filename: string, data: string, win?: Window | null) {
  const bin = atob(data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  if (win && !win.closed) win.location.href = url;
  else downloadBase64(filename, data, "application/pdf");
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
