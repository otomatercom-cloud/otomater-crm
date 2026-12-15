"use client";
import { Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { EntityPage } from "@/components/entitypage";
import { useMe } from "@/components/shell";
import { Alert, Button, Card, Input, Label, Modal, PageHeader, Select } from "@/components/ui";
import { createRec, errMsg, m2oId, readRec, searchRead, unlinkRec, writeRec } from "@/lib/api";
import { configEntities, GATE_STAGES, MILESTONE_KINDS } from "@/lib/entities";

type L = { id?: number; name: string; percentage: number; kind: string; gate_stage: string | false; due_days: number };

function TemplateEditor({ id, onDone }: { id?: number; onDone: () => void }) {
  const [name, setName] = useState("");
  const [lines, setLines] = useState<L[]>([{ name: "Advance", percentage: 50, kind: "advance", gate_stage: "development", due_days: 0 }]);
  const [orig, setOrig] = useState<number[]>([]);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (!id) return;
    readRec("otm.payment.template", id, ["name"]).then((r) => setName(r.name));
    searchRead("otm.payment.template.line", [["template_id", "=", id]], ["name", "percentage", "kind", "gate_stage", "due_days"], 0, 50, "sequence, id").then((r) => { setLines(r.records); setOrig(r.records.map((x: any) => x.id)); });
  }, [id]);
  const total = lines.reduce((a, l) => a + (Number(l.percentage) || 0), 0);
  const ok = Math.abs(total - 100) < 0.001;
  const set = (i: number, p: Partial<L>) => setLines((ls) => ls.map((l, k) => (k === i ? { ...l, ...p } : l)));
  async function save() {
    setErr("");
    try {
      const cmds: any[] = orig.filter((o) => !lines.some((l) => l.id === o)).map((o) => [2, o, 0]);
      lines.forEach((l, i) => { const v = { name: l.name, percentage: l.percentage, kind: l.kind, gate_stage: l.gate_stage || false, due_days: l.due_days, sequence: (i + 1) * 10 }; cmds.push(l.id ? [1, l.id, v] : [0, 0, v]); });
      if (id) await writeRec("otm.payment.template", id, { name, line_ids: cmds }); else await createRec("otm.payment.template", { name, line_ids: cmds });
      onDone();
    } catch (e) { setErr(errMsg(e)); }
  }
  return (
    <div className="space-y-3">
      {err && <Alert>{err}</Alert>}
      <div><Label>Template Name</Label><Input value={name} onChange={(e) => setName(e.target.value)} /></div>
      {lines.map((l, i) => (
        <div key={i} className="rounded-lg border border-cool-light p-2 grid grid-cols-2 md:grid-cols-6 gap-2">
          <div className="col-span-2"><Label>Milestone</Label><Input value={l.name} onChange={(e) => set(i, { name: e.target.value })} /></div>
          <div><Label>%</Label><Input type="number" inputMode="decimal" value={l.percentage} onChange={(e) => set(i, { percentage: Number(e.target.value) })} /></div>
          <div><Label>Type</Label><Select value={l.kind} onChange={(e) => set(i, { kind: e.target.value })}>{MILESTONE_KINDS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</Select></div>
          <div><Label>Paid before stage</Label><Select value={l.gate_stage || ""} onChange={(e) => set(i, { gate_stage: e.target.value || false })}><option value="">No gate</option>{GATE_STAGES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</Select></div>
          <div className="flex items-end gap-2"><div className="flex-1"><Label>Due (days)</Label><Input type="number" value={l.due_days} onChange={(e) => set(i, { due_days: Number(e.target.value) })} /></div>
            <button aria-label="Remove" className="p-2 text-red-600" onClick={() => setLines(lines.filter((_, k) => k !== i))}><Trash2 size={16} /></button></div>
        </div>
      ))}
      <div className="flex justify-between items-center">
        <Button size="sm" variant="outline" onClick={() => setLines([...lines, { name: "", percentage: 0, kind: "other", gate_stage: false, due_days: 0 }])}><Plus size={14} /> Milestone</Button>
        <span className={`text-sm font-semibold ${ok ? "text-emerald" : "text-red-600"}`}>Total {total}% {ok ? "" : "(must be 100%)"}</span>
      </div>
      <Button className="w-full" disabled={!ok || !name} onClick={save}>Save Template</Button>
    </div>
  );
}

function Templates() {
  const [tick, setTick] = useState(0);
  const [edit, setEdit] = useState<number | "new" | null>(null);
  const [rows, setRows] = useState<any[]>([]);
  const load = useCallback(() => { searchRead("otm.payment.template", [], ["name", "total_percent"], 0, 50, "sequence").then((r) => setRows(r.records)); }, []);
  useEffect(() => { load(); }, [load, tick]);
  return (
    <div>
      <PageHeader title="Payment Percentage Templates" actions={<Button onClick={() => setEdit("new")}><Plus size={16} /> New</Button>} />
      <Card>{rows.map((r) => (
        <button key={r.id} onClick={() => setEdit(r.id)} className="w-full flex justify-between px-4 py-3 text-sm border-t first:border-0 border-cool-light hover:bg-soft"><span className="font-medium">{r.name}</span><span>{r.total_percent}%</span></button>
      ))}</Card>
      <Modal open={edit !== null} onClose={() => setEdit(null)} title="Payment Template" wide>
        {edit !== null && <TemplateEditor id={edit === "new" ? undefined : edit} onDone={() => { setEdit(null); setTick((t) => t + 1); }} />}
      </Modal>
    </div>
  );
}

export default function Page() {
  const me = useMe();
  const [sel, setSel] = useState("templates");
  const admin = me.groups.admin;
  const items = [{ key: "templates", title: "Payment Templates" }, ...configEntities.map((c) => ({ key: c.key, title: c.title }))];
  const ent = configEntities.find((c) => c.key === sel);
  return (
    <div className="space-y-4">
      <PageHeader title="Configuration" subtitle="Products are under Products & Services. Users and roles are managed in Odoo (Settings > Users)." />
      <div className="flex gap-2 overflow-x-auto pb-1">
        {items.map((i) => <button key={i.key} onClick={() => setSel(i.key)} className={`shrink-0 rounded-full border px-3 py-1.5 text-sm ${sel === i.key ? "bg-emerald text-white border-emerald" : "bg-white border-cool"}`}>{i.title}</button>)}
      </div>
      {sel === "templates" ? <Templates /> : ent && <EntityPage key={ent.key} title={ent.title} model={ent.model} cols={ent.cols} fields={ent.fields} search={["display_name"]} canCreate={admin || ent.key === "product-categories"} canEdit={admin || ent.key === "product-categories"} />}
    </div>
  );
}
