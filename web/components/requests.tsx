"use client";
import { Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { FieldDef, FieldGrid, RecordForm } from "@/components/fields";
import { useMe } from "@/components/shell";
import { Alert, Badge, Button, Card, Modal, Spinner } from "@/components/ui";
import { callMethod, errMsg, fmtDate, m2oId, m2oName, money, searchRead } from "@/lib/api";
import { METHODS, toMap } from "@/lib/constants";

const TYPES: [string, string][] = [["vps", "VPS / Server"], ["domain", "Domain"], ["ssl", "SSL Certificate"], ["hosting", "Hosting"], ["email", "Email / Workspace"], ["api", "API / Subscription"], ["amc", "AMC / Support"], ["other", "Other"]];
const CYCLES: [string, string][] = [["monthly", "Monthly"], ["quarterly", "Quarterly"], ["half_yearly", "Half-yearly"], ["yearly", "Yearly"], ["two_yearly", "Every 2 years"], ["none", "One-time / manual"]];
const STATE: [string, string][] = [["draft", "Draft"], ["pending", "Waiting Management Approval"], ["approved", "Waiting Accounts Purchase"], ["purchased", "Purchased - Deployment to Receive"], ["delivered", "Delivered"], ["rejected", "Rejected"], ["cancelled", "Cancelled"]];
const TONE: Record<string, string> = { draft: "gray", pending: "amber", approved: "blue", purchased: "blue", delivered: "green", rejected: "red", cancelled: "gray" };
const STRIPE: Record<string, string> = { draft: "border-l-cool", pending: "border-l-amber-500", approved: "border-l-blue-500", purchased: "border-l-blue-500", delivered: "border-l-emerald", rejected: "border-l-red-500", cancelled: "border-l-cool" };
const STEPS: [string, string][] = [["pending", "Management"], ["approved", "Accounts"], ["purchased", "Deployment"], ["delivered", "Delivered"]];
const ORDER = ["draft", "pending", "approved", "purchased", "delivered"];
const CUST: Record<string, [string, string]> = { none: ["Not billed", "gray"], pending: ["To collect", "amber"], partial: ["Partly collected", "blue"], paid: ["Collected", "green"] };

const requestFields: FieldDef[] = [
  { name: "name", label: "Service Needed (e.g. Production VPS 8GB)", type: "char", required: true, span: 2 },
  { name: "project_id", label: "Project", type: "m2o", relation: "otm.project", required: true },
  { name: "service_type", label: "Service Type", type: "select", options: TYPES, required: true },
  { name: "estimated_cost", label: "Estimated Cost", type: "float", required: true },
  { name: "bill_customer", label: "Collect this cost from customer", type: "bool" },
  { name: "customer_charge", label: "Amount to collect from customer", type: "float" },
  { name: "requirement", label: "Requirement / Configuration needed", type: "text", span: 2 },
];
type Dlg = { id: number; kind: "reject" | "purchase" | "handover" | "collect"; r: any };

export function RequestBoard({ projectId, billedOnly, onChanged }: { projectId?: number; billedOnly?: boolean; onChanged?: () => void }) {
  const me = useMe();
  const cur = me.currency;
  const [rows, setRows] = useState<any[] | null>(null);
  const [err, setErr] = useState("");
  const [create, setCreate] = useState(false);
  const [dlg, setDlg] = useState<Dlg | null>(null);
  const [val, setVal] = useState<any>({});
  const [busy, setBusy] = useState(false);
  const isAdmin = !!me.groups.admin;
  const isAcc = !!(me.groups.admin || me.groups.accountant);
  const isDev = !!(me.groups.admin || me.groups.project_manager || me.groups.developer);
  const load = useCallback(() => {
    const d: any[] = projectId ? [["project_id", "=", projectId]] : [];
    if (billedOnly) d.push(["bill_customer", "=", true]);
    searchRead("otm.service.request", d, ["reference", "name", "project_id", "service_type", "requirement", "estimated_cost", "state", "requested_by", "actual_cost", "purchase_ref", "vendor_id", "bill_customer", "customer_charge", "customer_paid", "customer_balance", "customer_status", "reject_reason", "handover_note", "service_id"], 0, 200, "id desc")
      .then((r) => setRows(r.records)).catch((e) => setErr(errMsg(e)));
  }, [projectId, billedOnly]);
  useEffect(() => { load(); }, [load]);
  async function call(id: number, method: string, args: any[] = []) {
    if (busy) return;
    setBusy(true); setErr("");
    try { await callMethod("otm.service.request", id, method, args); setDlg(null); load(); onChanged?.(); } catch (e) { setErr(errMsg(e)); }
    setBusy(false);
  }
  function open(kind: Dlg["kind"], r: any) {
    setDlg({ id: r.id, kind, r });
    setVal(kind === "purchase" ? { actual_cost: r.estimated_cost } : kind === "collect" ? { amount: r.customer_balance, method: "bank", date: new Date().toISOString().slice(0, 10) } : kind === "handover" ? { renewal_cycle: "yearly", renewal_amount: r.actual_cost } : {});
  }
  const set = (n: string, v: any) => setVal((o: any) => ({ ...o, [n]: v }));
  const dlgFields: Record<Dlg["kind"], FieldDef[]> = {
    reject: [{ name: "reason", label: "Reason for rejecting", type: "text", required: true, span: 2 }],
    purchase: [{ name: "actual_cost", label: "Purchase Amount", type: "float", required: true }, { name: "reference", label: "Purchase Reference / Invoice No.", type: "char" },
      { name: "vendor_id", label: "Vendor (type a name to add a new one)", type: "m2o", relation: "res.partner", quickCreate: true }, { name: "note", label: "Note", type: "text", span: 2 }],
    handover: [{ name: "expiry_date", label: "Service Expiry / Renewal Date", type: "date", required: true }, { name: "renewal_cycle", label: "Renewal Cycle", type: "select", options: CYCLES },
      { name: "renewal_amount", label: "Renewal Amount", type: "float" }, { name: "provider", label: "Provider", type: "char" },
      { name: "note", label: "Configuration / Setup note (no passwords)", type: "text", span: 2 }],
    collect: [{ name: "amount", label: "Amount received from customer", type: "float", required: true }, { name: "date", label: "Date", type: "date", required: true },
      { name: "method", label: "Payment Method", type: "select", options: METHODS, required: true }, { name: "reference", label: "Transaction Reference", type: "char" }],
  };
  function submitDlg() {
    if (!dlg) return;
    if (dlg.kind === "reject") call(dlg.id, "action_reject", [val.reason || ""]);
    else if (dlg.kind === "purchase") call(dlg.id, "action_purchase", [Number(val.actual_cost) || 0, val.reference || "", m2oId(val.vendor_id) || false, val.note || ""]);
    else if (dlg.kind === "handover") call(dlg.id, "action_handover", [val.note || "", val.expiry_date || false, val.renewal_cycle || "yearly", Number(val.renewal_amount) || 0, val.provider || ""]);
    else call(dlg.id, "action_add_collection", [Number(val.amount) || 0, val.date || false, val.method || "bank", val.reference || "", ""]);
  }
  const titles = { reject: "Reject Request", purchase: "Record Purchase", handover: "Receive Service (Deployment Team)", collect: "Customer Payment Received" };
  const waiting = (rows || []).filter((r) => ["pending", "approved", "purchased"].includes(r.state)).length;
  const toCollect = (rows || []).reduce((a, r) => a + (r.customer_balance || 0), 0);
  const fields = requestFields.map((f) => (projectId && f.name === "project_id" ? { ...f, readonly: true } : f));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm text-navy/70">{billedOnly ? "Service charges billed to the customer (VPS, domain, etc.)." : "Deployment team requests a service - management approves - accounts purchase - deployment team receives."}</div>
        {isDev && !billedOnly && <Button size="sm" onClick={() => setCreate(true)}><Plus size={14} /> Request Service</Button>}
      </div>
      {err && <Alert>{err}</Alert>}
      {!rows ? <Spinner /> : (<>
        <Card className="p-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
          <span><b>{waiting}</b> in progress</span><span><b>{rows.filter((r) => r.state === "delivered").length}</b> delivered</span>
          <span>To collect from customer: <b className={toCollect > 0 ? "text-amber-700" : ""}>{money(toCollect, cur)}</b></span>
        </Card>
        {rows.length === 0 && <Card className="p-4 text-sm text-navy/60">{billedOnly ? "No service charges billed to the customer." : "No service requests yet."}</Card>}
        <div className="grid gap-3 md:grid-cols-2">
          {rows.map((r) => {
            const idx = ORDER.indexOf(r.state);
            const cs = CUST[r.customer_status] || CUST.none;
            return (
              <Card key={r.id} className={`p-3 border-l-4 ${STRIPE[r.state]} space-y-2`}>
                <div className="flex items-start justify-between gap-2">
                  <div><div className="text-[11px] text-cool">{r.reference}{!projectId && ` - ${m2oName(r.project_id)}`} - {toMap(TYPES)[r.service_type]}</div><div className="font-medium">{r.name}</div></div>
                  <Badge tone={TONE[r.state]}>{toMap(STATE)[r.state]}</Badge>
                </div>
                {idx >= 0 && (
                  <div className="flex flex-wrap items-center gap-1 text-[11px]">
                    {STEPS.map(([c, l], i) => { const si = ORDER.indexOf(c); const done = idx > si || (c === "delivered" && r.state === "delivered"); const now = idx === si; return (
                      <span key={c} className={`rounded-full px-2 py-0.5 border ${done ? "bg-emerald-soft text-emerald border-emerald/40" : now ? "bg-emerald text-white border-emerald" : "bg-white border-cool text-navy/50"}`}>{done ? "✓ " : ""}{l}{i < 3 ? "" : ""}</span>); })}
                  </div>
                )}
                {r.requirement && <div className="text-xs text-navy/70 whitespace-pre-wrap">{r.requirement}</div>}
                <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs">
                  <span className="text-navy/60">Estimated</span><span className="text-right">{money(r.estimated_cost, cur)}</span>
                  {r.actual_cost > 0 && <><span className="text-navy/60">Purchased for</span><span className="text-right">{money(r.actual_cost, cur)}{r.purchase_ref ? ` (${r.purchase_ref})` : ""}</span></>}
                  {r.bill_customer && <><span className="text-navy/60">Customer pays</span><span className="text-right">{money(r.customer_charge, cur)} <Badge tone={cs[1]}>{cs[0]}</Badge></span>
                    {r.customer_paid > 0 && <><span className="text-navy/60">Collected / balance</span><span className="text-right">{money(r.customer_paid, cur)} / {money(r.customer_balance, cur)}</span></>}</>}
                </div>
                {r.reject_reason && r.state === "rejected" && <Alert>{r.reject_reason}</Alert>}
                <div className="flex flex-wrap gap-2 pt-1">
                  {["draft", "rejected"].includes(r.state) && isDev && <Button size="sm" onClick={() => call(r.id, "action_submit")}>Send for Approval</Button>}
                  {r.state === "pending" && isAdmin && <><Button size="sm" onClick={() => call(r.id, "action_approve")}>Approve</Button><Button size="sm" variant="outline" onClick={() => open("reject", r)}>Reject</Button></>}
                  {r.state === "approved" && isAcc && <Button size="sm" onClick={() => open("purchase", r)}>Record Purchase</Button>}
                  {r.state === "purchased" && isDev && <Button size="sm" onClick={() => open("handover", r)}>Receive & Set Up</Button>}
                  {r.bill_customer && r.customer_balance > 0 && ["approved", "purchased", "delivered"].includes(r.state) && isAcc && <Button size="sm" variant="outline" onClick={() => open("collect", r)}>Customer Payment</Button>}
                  {["draft", "pending"].includes(r.state) && isDev && <Button size="sm" variant="outline" onClick={() => call(r.id, "action_cancel")}>Cancel</Button>}
                </div>
              </Card>
            );
          })}
        </div>
      </>)}
      <Modal open={create} onClose={() => setCreate(false)} title="Request Service for Deployment" wide>
        {create && <RecordForm model="otm.service.request" fields={fields}
          defaults={{ service_type: "vps", bill_customer: true, ...(projectId ? { project_id: [projectId, ""] } : {}) }}
          extra={projectId ? { project_id: projectId } : undefined} onCancel={() => setCreate(false)} onSaved={() => { setCreate(false); load(); }} />}
      </Modal>
      <Modal open={!!dlg} onClose={() => setDlg(null)} title={dlg ? titles[dlg.kind] : ""}>
        {dlg && (
          <div className="space-y-3">
            <div className="text-sm text-navy/70">{dlg.r.reference} - {dlg.r.name}</div>
            <FieldGrid fields={dlgFields[dlg.kind]} values={val} onChange={set} />
            <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setDlg(null)}>Cancel</Button><Button disabled={busy} onClick={submitDlg}>{busy ? "Saving..." : "Save"}</Button></div>
          </div>
        )}
      </Modal>
    </div>
  );
}
