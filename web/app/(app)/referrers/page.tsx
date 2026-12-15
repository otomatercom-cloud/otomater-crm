"use client";
import { Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { DataList, Col } from "@/components/datalist";
import { useMe } from "@/components/shell";
import { Alert, Button, Card, Input, Label, Modal, PageHeader, Select, StatusBadge, Textarea } from "@/components/ui";
import { callMethod, createRec, errMsg, m2oName, money, readRec, searchRead, writeRec } from "@/lib/api";
import { METHODS } from "@/lib/constants";

const cols: Col[] = [
  { key: "name", label: "Referrer" }, { key: "phone", label: "Phone", mobile: false }, { key: "lead_count", label: "Projects", type: "num" },
  { key: "commission_total", label: "Total Commission", type: "money" }, { key: "earned_amount", label: "Earned", type: "money", mobile: false },
  { key: "paid_amount", label: "Paid", type: "money" }, { key: "payable_amount", label: "Payable Now", type: "money" },
];
const STATE: Record<string, string> = { pending: "Not earned yet", partial: "Partly earned", earned: "Fully earned", paid: "Paid out" };
const today = () => new Date().toISOString().slice(0, 10);

function Detail({ id, cur, canPay, onChanged }: { id: number; cur: string; canPay: boolean; onChanged: () => void }) {
  const [ref, setRef] = useState<any>(null);
  const [rows, setRows] = useState<any[]>([]);
  const [err, setErr] = useState("");
  const [pay, setPay] = useState<any>(null);
  const [form, setForm] = useState<any>({ amount: 0, date: today(), method: "bank", reference: "" });
  const load = useCallback(() => {
    readRec("otm.referrer", id, ["name", "phone", "payout_details", "commission_total", "earned_amount", "paid_amount", "payable_amount"]).then(setRef).catch((e) => setErr(errMsg(e)));
    searchRead("otm.referral.commission", [["referrer_id", "=", id]], ["project_id", "commission_type", "commission_value", "total_commission", "earned_amount", "paid_amount", "payable_amount", "state", "payout_ids"], 0, 100, "id desc").then((r) => setRows(r.records)).catch((e) => setErr(errMsg(e)));
  }, [id]);
  useEffect(load, [load]);
  async function save() {
    setErr("");
    try { await writeRec("otm.referrer", id, { name: ref.name, phone: ref.phone || false, payout_details: ref.payout_details || false }); onChanged(); load(); } catch (e) { setErr(errMsg(e)); }
  }
  async function payout() {
    setErr("");
    try { await callMethod("otm.referral.commission", pay.id, "action_add_payout", [], { amount: Number(form.amount), date: form.date, method: form.method, reference: form.reference }); setPay(null); onChanged(); load(); } catch (e) { setErr(errMsg(e)); }
  }
  if (!ref) return <div className="text-cool">Loading...</div>;
  return (
    <div className="space-y-4">
      {err && <Alert>{err}</Alert>}
      <div className="grid grid-cols-2 gap-2 text-sm">
        {[["Total Commission", ref.commission_total], ["Earned", ref.earned_amount], ["Paid", ref.paid_amount], ["Payable Now", ref.payable_amount]].map(([l, v]) => (
          <div key={l as string} className="rounded-lg border border-emerald/30 bg-emerald-soft/50 p-2"><div className="text-xs text-navy/60">{l}</div><div className="font-semibold tabular-nums">{money(v, cur)}</div></div>
        ))}
      </div>
      <div className="grid md:grid-cols-2 gap-2">
        <div><Label>Name</Label><Input value={ref.name || ""} onChange={(e) => setRef({ ...ref, name: e.target.value })} /></div>
        <div><Label>Phone</Label><Input value={ref.phone || ""} onChange={(e) => setRef({ ...ref, phone: e.target.value })} /></div>
        <div className="md:col-span-2"><Label>Bank / UPI details</Label><Textarea value={ref.payout_details || ""} onChange={(e) => setRef({ ...ref, payout_details: e.target.value })} /></div>
      </div>
      <Button size="sm" onClick={save}>Save Referrer</Button>
      <h3 className="font-semibold pt-2">Commissions by project</h3>
      {rows.length === 0 && <div className="text-sm text-cool">No commissions yet. Commission is created when a referred lead becomes a project.</div>}
      {rows.map((r) => (
        <div key={r.id} className="rounded-lg border border-emerald/30 p-3 space-y-1 text-sm">
          <div className="flex items-center justify-between gap-2"><span className="font-medium">{m2oName(r.project_id)}</span><StatusBadge value={r.state} label={STATE[r.state]} /></div>
          <div className="text-navy/70">{r.commission_type === "percent" ? `${r.commission_value}% of quotation` : "Flat"} - Total {money(r.total_commission, cur)} - Earned {money(r.earned_amount, cur)} - Paid {money(r.paid_amount, cur)}</div>
          {canPay && r.payable_amount > 0 && <Button size="sm" onClick={() => { setPay(r); setForm({ amount: r.payable_amount, date: today(), method: "bank", reference: "" }); }}><Plus size={14} /> Pay {money(r.payable_amount, cur)}</Button>}
        </div>
      ))}
      <Modal open={!!pay} onClose={() => setPay(null)} title={`Pay commission - ${pay ? m2oName(pay.project_id) : ""}`}>
        <div className="space-y-3">
          <div className="text-xs text-navy/60">Payable now: {pay ? money(pay.payable_amount, cur) : ""}. More is released as the customer pays.</div>
          <div><Label>Amount</Label><Input type="number" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></div>
          <div><Label>Date</Label><Input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></div>
          <div><Label>Method</Label><Select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>{METHODS.filter(([k]) => k !== "card").map(([k, n]) => <option key={k} value={k}>{n}</option>)}</Select></div>
          <div><Label>Reference</Label><Input value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} /></div>
          <Button className="w-full" onClick={payout}>Record Payout</Button>
        </div>
      </Modal>
    </div>
  );
}

export default function Page() {
  const me = useMe();
  const canPay = !!(me.groups.admin || me.groups.accountant);
  const canAdd = !!(me.groups.admin || me.groups.sales_manager || me.groups.accountant);
  const [sel, setSel] = useState<number | null>(null);
  const [add, setAdd] = useState(false);
  const [nf, setNf] = useState<any>({ name: "", phone: "", payout_details: "" });
  const [err, setErr] = useState("");
  const [tick, setTick] = useState(0);
  async function create() {
    setErr("");
    try { const r = await createRec("otm.referrer", { name: nf.name, phone: nf.phone || false, payout_details: nf.payout_details || false }); setAdd(false); setNf({ name: "", phone: "", payout_details: "" }); setTick((t) => t + 1); setSel(r.id); } catch (e) { setErr(errMsg(e)); }
  }
  return (
    <div>
      <PageHeader title="Referrals & Commission" subtitle="Agent-wise commission. Earned as the customer pays; release it from here"
        actions={canAdd ? <Button onClick={() => setAdd(true)}><Plus size={14} /> New Referrer</Button> : undefined} />
      <DataList model="otm.referrer" columns={cols} currency={me.currency} searchFields={["name", "phone"]} reloadKey={tick} onRow={(r) => setSel(r.id)} />
      <Modal open={sel !== null} onClose={() => setSel(null)} title="Referrer" wide>{sel !== null && <Detail id={sel} cur={me.currency} canPay={canPay} onChanged={() => setTick((t) => t + 1)} />}</Modal>
      <Modal open={add} onClose={() => setAdd(false)} title="New Referrer">
        <div className="space-y-3">
          {err && <Alert>{err}</Alert>}
          <div><Label>Name</Label><Input value={nf.name} onChange={(e) => setNf({ ...nf, name: e.target.value })} /></div>
          <div><Label>Phone</Label><Input type="tel" value={nf.phone} onChange={(e) => setNf({ ...nf, phone: e.target.value })} /></div>
          <div><Label>Bank / UPI details</Label><Textarea value={nf.payout_details} onChange={(e) => setNf({ ...nf, payout_details: e.target.value })} /></div>
          <Button className="w-full" disabled={!nf.name} onClick={create}>Create</Button>
        </div>
      </Modal>
    </div>
  );
}
