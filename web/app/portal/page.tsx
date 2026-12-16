"use client";
import { LifeBuoy, LogOut, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Badge, Button, Card, Input, Label, Modal, Progress, Select, Spinner, Textarea } from "@/components/ui";
import { fileToB64, portal } from "@/lib/portal";

const money = (v: any, c = "") => `${c ? c + " " : ""}${Number(v || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const TONE: Record<string, string> = { open: "blue", in_progress: "blue", waiting_customer: "amber", resolved: "green", closed: "gray", paid: "green", partial: "amber", overdue: "red", pending: "gray", active: "green", expiring: "amber", expired: "red" };
const CATS: [string, string][] = [["technical", "Technical Support"], ["bug", "Bug / Issue"], ["change", "Change Request"], ["billing", "Billing / Payment"], ["service", "Hosting / Service Renewal"], ["other", "Other"]];

export default function PortalHome() {
  const router = useRouter();
  const [ov, setOv] = useState<any>(null);
  const [tickets, setTickets] = useState<any[]>([]);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<"overview" | "support">("overview");
  const [nt, setNt] = useState(false);
  const [form, setForm] = useState<any>({ category: "technical", priority: "normal", subject: "", description: "" });
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const load = useCallback(() => {
    Promise.all([portal("overview"), portal("tickets")]).then(([o, t]) => { setOv(o); setTickets(t); }).catch((e) => setErr(e.message));
  }, []);
  useEffect(load, [load]);
  useEffect(() => { const timer = setInterval(() => { if (document.visibilityState === "visible") load(); }, 15000); return () => clearInterval(timer); }, [load]);
  async function logout() { await portal("logout"); router.replace("/portal/login"); }
  async function create() {
    setBusy(true); setErr("");
    try {
      const enc = await Promise.all(files.map(fileToB64));
      const r = await portal<any>("ticket_create", { ...form, files: enc });
      setNt(false); setForm({ category: "technical", priority: "normal", subject: "", description: "" }); setFiles([]);
      router.push(`/portal/tickets/${r.id}`);
    } catch (e) { setErr(e instanceof Error ? e.message : "Failed"); }
    setBusy(false);
  }
  if (!ov) return <div className="p-6">{err ? <Alert>{err}</Alert> : <Spinner />}</div>;
  const p = ov.project, cur = ov.currency;
  return (
    <div className="max-w-3xl mx-auto p-3 md:p-6 space-y-4">
      <div className="rounded-2xl bg-gradient-to-r from-navy via-[#0c4448] to-emerald text-white p-4 flex items-start justify-between gap-3">
        <div>
          <div className="text-xs text-white/70">Service Code {p.service_code}</div>
          <h1 className="text-xl font-semibold">{p.name}</h1>
          <div className="text-sm text-white/80">{p.customer} - Project Manager: {p.manager || "-"}</div>
        </div>
        <button onClick={logout} aria-label="Sign out" className="p-2 rounded-lg bg-white/10"><LogOut size={18} /></button>
      </div>
      {err && <Alert>{err}</Alert>}
      <div className="flex gap-2">
        <Button variant={tab === "overview" ? "primary" : "outline"} onClick={() => setTab("overview")}>Project</Button>
        <Button variant={tab === "support" ? "primary" : "outline"} onClick={() => setTab("support")}><LifeBuoy size={14} /> Support {ov.open_tickets ? `(${ov.open_tickets})` : ""}</Button>
      </div>
      {tab === "overview" && (<>
        <Card className="p-4 space-y-2">
          <div className="flex items-center justify-between"><h2 className="font-semibold">Status</h2><Badge tone="green">{p.stage}</Badge></div>
          <Progress value={p.progress} />
          <div className="text-xs text-navy/60">Start {p.start_date || "-"} - Expected completion {p.expected_end_date || "-"}</div>
        </Card>
        <Card className="p-4 space-y-2">
          <h2 className="font-semibold">Payments</h2>
          <div className="grid grid-cols-3 gap-2 text-sm">
            <div><div className="text-xs text-navy/60">Project value</div>{money(ov.project_value, cur)}</div>
            <div><div className="text-xs text-navy/60">Paid</div><span className="text-emerald">{money(ov.received, cur)}</span></div>
            <div><div className="text-xs text-navy/60">Balance</div>{money(ov.pending, cur)}</div>
          </div>
          {ov.milestones.map((m: any, i: number) => (
            <div key={i} className="flex items-center justify-between text-sm border-t border-cool-light pt-2">
              <div><div>{m.name}</div><div className="text-xs text-navy/60">{money(m.paid, cur)} of {money(m.expected, cur)}{m.due_date ? ` - due ${m.due_date}` : ""}</div></div>
              <Badge tone={TONE[m.status]}>{m.status}</Badge>
            </div>
          ))}
        </Card>
        {ov.services.length > 0 && (
          <Card className="p-4 space-y-2">
            <h2 className="font-semibold">Hosting & Services</h2>
            {ov.services.map((s: any, i: number) => (
              <div key={i} className="flex items-center justify-between text-sm border-t border-cool-light pt-2 first:border-0 first:pt-0">
                <div><div>{s.name} <span className="text-xs text-navy/60">{s.type}{s.provider ? ` - ${s.provider}` : ""}</span></div>
                  <div className="text-xs text-navy/60">Expires {s.expiry_date}{s.renewal_amount ? ` - renewal ${money(s.renewal_amount, cur)}` : ""}</div></div>
                <Badge tone={TONE[s.state]}>{s.days_left < 0 ? "Expired" : `${s.days_left}d left`}</Badge>
              </div>
            ))}
          </Card>
        )}
      </>)}
      {tab === "support" && (
        <div className="space-y-3">
          <Button onClick={() => setNt(true)}><Plus size={14} /> New Support Request</Button>
          {tickets.length === 0 && <Card className="p-4 text-sm text-navy/60">No support requests yet.</Card>}
          {tickets.map((t) => (
            <Link key={t.id} href={`/portal/tickets/${t.id}`}>
              <Card className="p-3 mb-2 flex items-center justify-between gap-2">
                <div><div className="text-xs text-cool">{t.number} - {t.category}</div><div className="font-medium">{t.subject}</div><div className="text-xs text-navy/60">Updated {t.last_activity.slice(0, 16)}</div></div>
                <Badge tone={TONE[t.state]}>{t.state_label}</Badge>
              </Card>
            </Link>
          ))}
        </div>
      )}
      <Modal open={nt} onClose={() => setNt(false)} title="New Support Request" wide>
        <div className="space-y-3">
          <div className="grid md:grid-cols-2 gap-2">
            <div><Label>Type</Label><Select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{CATS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</Select></div>
            <div><Label>Priority</Label><Select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent - site is down</option></Select></div>
          </div>
          <div><Label>Subject</Label><Input value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} /></div>
          <div><Label>Describe the problem</Label><Textarea rows={5} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
          <div>
            <input ref={fileRef} type="file" multiple accept="image/*,application/pdf,.txt,.log,.zip" className="hidden" onChange={(e) => setFiles(Array.from(e.target.files || []).slice(0, 4))} />
            <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}>{files.length ? `${files.length} file(s) attached` : "Attach screenshot / file"}</Button>
          </div>
          <Button className="w-full" disabled={busy || !form.subject || !form.description} onClick={create}>{busy ? "Sending..." : "Submit"}</Button>
        </div>
      </Modal>
    </div>
  );
}
