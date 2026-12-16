"use client";
import { ChevronLeft, Paperclip } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Badge, Button, Card, Spinner, Textarea } from "@/components/ui";
import { fileToB64, portal } from "@/lib/portal";

const TONE: Record<string, string> = { open: "blue", in_progress: "blue", waiting_customer: "amber", resolved: "green", closed: "gray" };

export default function PortalTicket() {
  const { id } = useParams<{ id: string }>();
  const [t, setT] = useState<any>(null);
  const [err, setErr] = useState("");
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const load = useCallback(() => { portal("ticket", { id: Number(id) }).then(setT).catch((e) => setErr(e.message)); }, [id]);
  useEffect(load, [load]);
  // live chat: refresh every 4s while the tab is visible
  useEffect(() => {
    const timer = setInterval(() => { if (document.visibilityState === "visible") portal("ticket", { id: Number(id) }).then((n: any) => setT((o: any) => (o && o.messages.length === n.messages.length && o.state === n.state ? o : n))).catch(() => {}); }, 4000);
    return () => clearInterval(timer);
  }, [id]);
  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [t?.messages?.length]);
  async function send() {
    if (busy || !body.trim()) return;
    setBusy(true); setErr("");
    try { const enc = await Promise.all(files.map(fileToB64)); await portal("ticket_reply", { id: Number(id), body, files: enc }); setBody(""); setFiles([]); load(); }
    catch (e) { setErr(e instanceof Error ? e.message : "Failed"); }
    setBusy(false);
  }
  async function open(f: any) {
    try {
      const a = await portal<any>("attachment", { id: f.id });
      const bin = atob(a.data); const arr = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([arr], { type: a.mimetype })); const el = document.createElement("a"); el.href = url; el.download = a.name; el.click(); URL.revokeObjectURL(url);
    } catch (e) { setErr(e instanceof Error ? e.message : "Failed"); }
  }
  if (!t) return <div className="p-6">{err ? <Alert>{err}</Alert> : <Spinner />}</div>;
  return (
    <div className="max-w-3xl mx-auto p-3 md:p-6 space-y-3">
      <Link href="/portal" className="inline-flex items-center gap-1 text-sm text-emerald"><ChevronLeft size={16} /> Back</Link>
      <Card className="p-4 flex items-start justify-between gap-2">
        <div><div className="text-xs text-cool">{t.number} - {t.category}</div><h1 className="text-lg font-semibold">{t.subject}</h1></div>
        <Badge tone={TONE[t.state]}>{t.state_label}</Badge>
      </Card>
      {err && <Alert>{err}</Alert>}
      {t.messages.map((m: any) => (
        <div key={m.id} className={`flex ${m.staff ? "justify-start" : "justify-end"}`}>
          <div className={`max-w-[88%] rounded-2xl px-3 py-2 text-sm ${m.staff ? "bg-white border border-emerald/30" : "bg-emerald text-white"}`}>
            <div className={`text-[11px] mb-1 ${m.staff ? "text-navy/60" : "text-white/80"}`}>{m.staff ? `${m.who} (Otomater support)` : "You"} - {m.date.slice(0, 16)}</div>
            <div className="whitespace-pre-wrap">{m.body}</div>
            {m.files.map((f: any) => <button key={f.id} onClick={() => open(f)} className="mt-1 mr-2 inline-flex items-center gap-1 underline text-xs"><Paperclip size={12} />{f.name}</button>)}
          </div>
        </div>
      ))}
      <div ref={endRef} />
      {t.state === "closed" ? <Alert tone="amber">This ticket is closed. Please raise a new request if you need more help.</Alert> : (
        <Card className="p-3 space-y-2">
          <Textarea rows={3} placeholder="Write a reply..." value={body} onChange={(e) => setBody(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) send(); }} />
          <div className="flex items-center justify-between gap-2">
            <div>
              <input ref={fileRef} type="file" multiple accept="image/*,application/pdf,.txt,.log,.zip" className="hidden" onChange={(e) => setFiles(Array.from(e.target.files || []).slice(0, 4))} />
              <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}><Paperclip size={14} /> {files.length ? `${files.length} file(s)` : "Attach"}</Button>
            </div>
            <Button disabled={busy || !body.trim()} onClick={send}>{busy ? "Sending..." : t.state === "resolved" ? "Reopen & Send" : "Send"}</Button>
          </div>
        </Card>
      )}
    </div>
  );
}
