"use client";
import { Pencil, Plus, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { RecordForm } from "@/components/fields";
import { useMe } from "@/components/shell";
import { Alert, Badge, Button, Card, Empty, Input, Label, Modal, Select, Spinner, Textarea } from "@/components/ui";
import { callMethod, errMsg, fmtDate, m2oId, m2oName, money, searchRead } from "@/lib/api";
import { SERVICE_CYCLES, SERVICE_TYPES, serviceFields } from "@/lib/entities";

const typeName = Object.fromEntries(SERVICE_TYPES);
const cycleName = Object.fromEntries(SERVICE_CYCLES);
const today = () => new Date().toISOString().slice(0, 10);

function Left({ s }: { s: any }) {
  if (s.closed) return <Badge tone="gray">Closed</Badge>;
  const d = s.days_left;
  if (d < 0) return <Badge tone="red">Expired {-d}d ago</Badge>;
  if (d === 0) return <Badge tone="red">Expires today</Badge>;
  return <Badge tone={d <= 7 ? "red" : d <= s.notify_days ? "amber" : "green"}>{d} day{d === 1 ? "" : "s"} left</Badge>;
}

export function ServiceBoard({ projectId }: { projectId?: number }) {
  const me = useMe();
  const canEdit = !!(me.groups.admin || me.groups.project_manager || me.groups.accountant);
  const [rows, setRows] = useState<any[] | null>(null);
  const [filter, setFilter] = useState("");
  const [err, setErr] = useState("");
  const [edit, setEdit] = useState<number | "new" | null>(null);
  const [renew, setRenew] = useState<any>(null);
  const [rf, setRf] = useState<any>({ new_expiry: "", amount: "", reference: "", notes: "" });
  const [tick, setTick] = useState(0);
  const load = useCallback(() => {
    const d: any[] = projectId ? [["project_id", "=", projectId]] : [];
    if (filter === "due") d.push(["state", "in", ["expiring", "expired"]], ["closed", "=", false]);
    if (filter === "closed") d.push(["closed", "=", true]);
    searchRead("otm.project.service", d, ["name", "project_id", "service_type", "provider", "configuration", "expiry_date", "days_left", "state", "renewal_amount", "renewal_cycle", "notify_days", "closed", "renewal_ids"], 0, 200, "closed, expiry_date")
      .then((r) => { setRows(r.records); setErr(""); }).catch((e) => setErr(errMsg(e)));
  }, [projectId, filter]);
  useEffect(load, [load, tick]);
  async function doRenew() {
    setErr("");
    try {
      await callMethod("otm.project.service", renew.id, "action_renew", [], { new_expiry: rf.new_expiry || false, amount: rf.amount === "" ? false : Number(rf.amount), paid_date: today(), reference: rf.reference, notes: rf.notes });
      setRenew(null); setTick((t) => t + 1);
    } catch (e) { setErr(errMsg(e)); }
  }
  const fields = serviceFields.map((f) => (projectId && f.name === "project_id" ? { ...f, readonly: true } : f));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 justify-between">
        <Select className="w-48" value={filter} onChange={(e) => setFilter(e.target.value)}><option value="">All services</option><option value="due">Expiring / expired</option><option value="closed">Closed</option></Select>
        {canEdit && <Button onClick={() => setEdit("new")}><Plus size={14} /> Add Service</Button>}
      </div>
      {err && <Alert>{err}</Alert>}
      {!rows ? <Spinner /> : rows.length === 0 ? <Empty text="No services added yet. Add VPS, domain, SSL etc. with expiry date and renewal amount." /> : rows.map((s) => (
        <Card key={s.id} className="p-3 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="font-semibold">{s.name} <span className="text-xs font-normal text-navy/60">{typeName[s.service_type]}{s.provider ? ` - ${s.provider}` : ""}</span></div>
              {!projectId && <div className="text-xs text-cool">{m2oName(s.project_id)}</div>}
            </div>
            <Left s={s} />
          </div>
          <div className="grid grid-cols-3 gap-2 text-sm">
            <div><div className="text-xs text-navy/60">Expiry</div>{fmtDate(s.expiry_date)}</div>
            <div><div className="text-xs text-navy/60">Renewal</div>{s.renewal_amount ? money(s.renewal_amount, me.currency) : "-"}</div>
            <div><div className="text-xs text-navy/60">Cycle</div>{cycleName[s.renewal_cycle]}</div>
          </div>
          {s.configuration && <details className="text-sm"><summary className="cursor-pointer text-emerald">Configuration</summary><pre className="whitespace-pre-wrap font-sans text-navy/80 mt-1">{s.configuration}</pre></details>}
          {canEdit && <div className="flex gap-2">
            <Button size="sm" onClick={() => { setRenew(s); setRf({ new_expiry: "", amount: s.renewal_amount || "", reference: "", notes: "" }); }}><RefreshCw size={14} /> Renew</Button>
            <Button size="sm" variant="outline" onClick={() => setEdit(s.id)}><Pencil size={14} /> Edit</Button>
          </div>}
        </Card>
      ))}
      <Modal open={edit !== null} onClose={() => setEdit(null)} title={edit === "new" ? "Add Service" : "Edit Service"} wide>
        {edit !== null && <RecordForm model="otm.project.service" fields={fields} id={edit === "new" ? undefined : edit}
          defaults={{ service_type: "vps", renewal_cycle: "yearly", notify_days: 15, start_date: today(), ...(projectId ? { project_id: [projectId, ""] } : {}) }}
          extra={projectId && edit === "new" ? { project_id: projectId } : undefined}
          onCancel={() => setEdit(null)} onSaved={() => { setEdit(null); setTick((t) => t + 1); }} />}
      </Modal>
      <Modal open={!!renew} onClose={() => setRenew(null)} title={`Renew - ${renew?.name || ""}`}>
        {renew && <div className="space-y-3">
          <div className="text-xs text-navy/60">Current expiry {fmtDate(renew.expiry_date)}. Leave the new date empty to extend by one {cycleName[renew.renewal_cycle]?.toLowerCase()} cycle.</div>
          <div><Label>New expiry date</Label><Input type="date" value={rf.new_expiry} onChange={(e) => setRf({ ...rf, new_expiry: e.target.value })} /></div>
          <div><Label>Amount paid</Label><Input type="number" value={rf.amount} onChange={(e) => setRf({ ...rf, amount: e.target.value })} /></div>
          <div><Label>Payment reference</Label><Input value={rf.reference} onChange={(e) => setRf({ ...rf, reference: e.target.value })} /></div>
          <div><Label>Notes</Label><Textarea value={rf.notes} onChange={(e) => setRf({ ...rf, notes: e.target.value })} /></div>
          <Button className="w-full" onClick={doRenew}>Record Renewal</Button>
        </div>}
      </Modal>
    </div>
  );
}
