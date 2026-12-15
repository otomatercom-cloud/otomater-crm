export async function portal<T = any>(action: string, params: Record<string, any> = {}): Promise<T> {
  const res = await fetch("/api/portal", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, params }) });
  const json = await res.json().catch(() => null);
  if (!json || !json.ok) {
    if (json?.code === "session" && typeof window !== "undefined" && !location.pathname.startsWith("/portal/login")) location.href = "/portal/login";
    throw new Error(json?.error || "Request failed.");
  }
  return json.data as T;
}
export function fileToB64(f: File): Promise<{ name: string; data: string }> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve({ name: f.name, data: String(r.result).split(",")[1] || "" });
    r.onerror = () => reject(new Error("Could not read file."));
    r.readAsDataURL(f);
  });
}
