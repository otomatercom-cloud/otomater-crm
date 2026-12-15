"use client";
import { Paperclip } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Col, DataList } from "@/components/datalist";
import { useMe } from "@/components/shell";
import { Alert, Badge, Button, Modal, PageHeader, Select, Spinner, StatusBadge, Textarea } from "@/components/ui";
import { callMethod, downloadBase64, errMsg, m2oName, odoo, readRec, searchRead } from "@/lib/api";

const STATES: [string, string][] = [["open", "Open"], ["in_progress", "In Progress"], ["waiting_customer", "Waiting for Customer"], ["resolved", "Resolved"], ["closed", "Closed"]];
const stateName = Object.fromEntries(STATES);
const cols: Col[] = [
  { key: "name", label: "Ticket" }, { key: "project_id", label: "Project", type: "m2o" }, { key: "subject", label: "Subject" },
  { key: "priority", label: "Priority", type: "badge" }, { key: "state", label: "Status", type: "badge", selection: stateName },
  { key: "last_activity", label: "Updated", type: "date", mobile: false },
];

function Ticket({ id, canReply, onChanged }: { id: number; canReply: boolean; onChanged: () => void }) {
  const [t, setT] = useState<any>(null);
  const [msgs, setMsgs] = useState<any[]>([]);
  const [files, setFiles] = useState<Record<number, any[]>>({});
  const [body, setBody] = useState("");
  const [state, setState] = useState("");
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    try {
      const rec = await readRec("otm.support.ticket", id, ["name", "project_id", "subject", "category", "priority", "state", "from_portal", "needs_reply"]);
      const m = await searchRead("otm.support.message", [["ticket_id", "=", id]], ["author_type", "author_name", "body", "date", "attachment_ids"], 0, 200, "date, id");
      const f: Record<number, any[]> = {};
      await Promise.all(m.records.filter((x: any) => x.attachment_ids?.length).map(async (x: any) => { f[x.id] = await odoo<any[]>("attachments", { model: "otm.support.message", res_id: x.id }); }));
      setT(rec); setMsgs(m.records); setFiles(f); setState(rec.state);
    } catch (e) { setErr(errMsg(e)); }
  }, [id]);
  useEffect(() => { load(); }, [load]);
  async function send() {
    setErr("");
    try { await callMethod("otm.support.ticket", id, "action_reply", [body], state && state !== t.state ? { state } : {}); setBody(""); await load(); onChanged(); }
    catch (e) { setErr(errMsg(e)); }
  }
  async function setSt(s: string) {
    setErr("");
    try { await callMethod("otm.support.ticket", id, "action_set_state", [s]); await load(); onChanged(); } catch (e) { setErr(errMsg(e)); }
  }
  async function dl(a: any) { const r = await odoo<any>("attachment_data", { att_id: a.id }); downloadBase64(r.filename, r.data, r.mimetype); }
  if (!t) return err ? <Alert>{err}</Alert> : <Spinner />;
  return (
    <div className="space-y-3">
      {err && <Alert>{err}</Alert>}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold">{t.name}</span><span>{m2oName(t.project_id)}</span><StatusBadge value={t.priority} />
        <Badge tone="blue">{stateName[t.state]}</Badge>{t.from_portal && <Badge tone="green">Customer portal</Badge>}
      </div>
      <div className="font-medium">{t.subject}</div>
      <div className="space-y-2 max-h-[45vh] overflow-auto">
        {msgs.map((m) => (
          <div key={m.id} className={`rounded-lg p-2 text-sm ${m.author_type === "staff" ? "bg-emerald-soft/60 border border-emerald/30" : "bg-soft"}`}>
            <div className="text-[11px] text-navy/60">{m.author_type === "staff" ? `${m.author_name} (staff)` : `${m.author_name} (customer)`} - {String(m.date).slice(0, 16)}</div>
            <div className="whitespace-pre-wrap">{m.body}</div>
            {(files[m.id] || []).map((a) => <button key={a.id} onClick={() => dl(a)} className="mr-2 mt-1 inline-flex items-center gap-1 text-xs underline"><Paperclip size={12} />{a.name}</button>)}
          </div>
        ))}
      </div>
      {canReply && (
        <div className="space-y-2">
          <Textarea rows={3} placeholder="Reply to customer..." value={body} onChange={(e) => setBody(e.target.value)} />
          <div className="flex flex-wrap gap-2 items-center">
            <Select className="w-48" value={state} onChange={(e) => setState(e.target.value)}>{STATES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</Select>
            <Button disabled={!body.trim()} onClick={send}>Send Reply</Button>
            {t.state !== "closed" && <Button variant="outline" onClick={() => setSt("closed")}>Close Ticket</Button>}
          </div>
        </div>
      )}
    </div>
  );
}

export default function Page() {
  const me = useMe();
  const canReply = !!(me.groups.admin || me.groups.project_manager || me.groups.accountant);
  const [sel, setSel] = useState<number | null>(null);
  const [f, setF] = useState("open");
  const [tick, setTick] = useState(0);
  const domain = f === "open" ? [["state", "in", ["open", "in_progress", "waiting_customer"]]] : f === "reply" ? [["needs_reply", "=", true]] : f ? [["state", "=", f]] : [];
  return (
    <div>
      <PageHeader title="Support Tickets" subtitle="Requests raised by customers from the portal or logged by staff" />
      <DataList model="otm.support.ticket" columns={cols} domain={domain} reloadKey={tick} searchFields={["name", "subject"]} order="last_activity desc" onRow={(r) => setSel(r.id)}
        extraFilters={<Select className="w-52" value={f} onChange={(e) => setF(e.target.value)}><option value="open">Open tickets</option><option value="reply">Waiting for our reply</option><option value="resolved">Resolved</option><option value="closed">Closed</option><option value="">All</option></Select>} />
      <Modal open={sel !== null} onClose={() => setSel(null)} title="Support Ticket" wide>{sel !== null && <Ticket id={sel} canReply={canReply} onChanged={() => setTick((t) => t + 1)} />}</Modal>
    </div>
  );
}
