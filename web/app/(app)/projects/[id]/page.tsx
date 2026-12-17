"use client";
import { FileText, Paperclip, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ModuleBoard, TaskBoard } from "@/components/boards";
import { BugBoard, QcPanel } from "@/components/bugs";
import { RequestBoard } from "@/components/requests";
import { DataList } from "@/components/datalist";
import { FieldDef, FieldGrid, RecordForm } from "@/components/fields";
import { useMe } from "@/components/shell";
import { ServiceBoard } from "@/components/services";
import { Alert, Badge, Button, Card, Input, Label, Modal, PageHeader, Progress, Select, Spinner, StatusBadge, Textarea } from "@/components/ui";
import { callMethod, createRec, downloadBase64, openBase64Pdf, errMsg, fmtDate, m2oName, money, odoo, readRec, searchRead, uploadFile, writeRec } from "@/lib/api";
import { expenseFields } from "@/lib/entities";
import { METHODS, PROJECT_STAGES, toMap } from "@/lib/constants";

const TABS = ["Overview", "Payments", "Tasks", "QC & Bugs", "Modules", "Service Requests", "Purchases", "Services", "Audit Trail"] as const;

function Row({ k, v }: { k: string; v: any }) {
  return <div className="flex justify-between gap-3 py-1.5 text-sm border-t first:border-0 border-cool-light"><span className="text-navy/60">{k}</span><span className="font-medium text-right">{v ?? "-"}</span></div>;
}

const STEPS: [string, string][] = [["development", "Development"], ["dev_done", "Dev Done"], ["qc_check", "QC Check"], ["implementation", "Deployment"], ["completed", "Completed"]];
const ORDER = ["awaiting_advance", "initiated", "requirement", "development", "testing", "dev_done", "qc_check", "awaiting_second", "implementation", "final_testing", "completed"];

function WorkflowCard({ p, canMove, isQc, isDev, run, onQc, onReq }: { p: any; canMove: boolean; isQc: boolean; isDev: boolean; run: (fn: () => Promise<any>, ok?: string) => void; onQc: () => void; onReq: () => void }) {
  const code = p.stage_code as string;
  if (["on_hold", "cancelled"].includes(code)) return null;
  const idx = ORDER.indexOf(code);
  const stepIdx = (c: string) => ORDER.indexOf(c);
  const cur = (c: string) => (c === "development" ? ["development", "testing"].includes(code) : c === "implementation" ? ["awaiting_second", "implementation", "final_testing"].includes(code) : code === c);
  const done = (c: string) => stepIdx(c) < idx && !cur(c);
  const move = (to: string, ok: string) => run(() => callMethod("otm.project", p.id, "action_move_stage", [to]), ok);
  let action: React.ReactNode = null;
  if (idx >= 3 && idx <= 4 && (isDev || canMove)) action = <Button onClick={() => move("dev_done", "Development marked as done.")}>Development Done</Button>;
  else if (code === "dev_done" && (isDev || canMove)) action = <Button onClick={() => move("qc_check", "Sent to QC check.")}>Send to QC Check</Button>;
  else if (code === "qc_check") action = (<>
    <Button disabled={!isQc || p.open_bug_count > 0} onClick={() => run(() => callMethod("otm.project", p.id, "action_qc_complete", []), "QC completed.")}>QC Complete - Go to Deployment</Button>
    <Button variant="outline" onClick={onQc}>{p.open_bug_count > 0 ? `${p.open_bug_count} open bug(s)` : "Bugs & Issues"}</Button></>);
  else if (code === "awaiting_second") action = <span className="text-sm text-amber-700">QC done. Waiting for the second payment before deployment.</span>;
  else if (["implementation", "final_testing"].includes(code) && (isDev || canMove)) action = (<>
    <Button variant="outline" onClick={onReq}>Service Requests (VPS, domain...)</Button>
    <Button onClick={() => move("completed", "Deployment completed. Project completed.")}>Deployment Complete - Finish Project</Button></>);
  return (
    <Card className="p-3 space-y-3">
      <div className="flex items-center gap-1 overflow-x-auto">
        {STEPS.map(([c, l], i) => (
          <div key={c} className="flex items-center gap-1 shrink-0">
            <span className={`rounded-full px-3 py-1 text-xs border ${cur(c) || (c === "completed" && code === "completed") ? "bg-emerald text-white border-emerald" : done(c) || code === "completed" ? "bg-emerald-soft text-emerald border-emerald/40" : "bg-white border-cool text-navy/60"}`}>{done(c) || (code === "completed" && c !== "completed") ? "✓ " : ""}{l}</span>
            {i < STEPS.length - 1 && <span className="text-cool">›</span>}
          </div>
        ))}
      </div>
      {action && <div className="flex flex-wrap items-center gap-2">{action}</div>}
    </Card>
  );
}

export default function ProjectDetail() {
  const { id } = useParams<{ id: string }>();
  const pid = Number(id);
  const me = useMe();
  const cur = me.currency;
  const [tab, setTab] = useState<(typeof TABS)[number]>("Overview");
  const [p, setP] = useState<any>(null);
  const [ms, setMs] = useState<any[]>([]);
  const [audit, setAudit] = useState<any[]>([]);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [override, setOverride] = useState(false);
  const [target, setTarget] = useState("");
  const [reason, setReason] = useState("");
  const [pay, setPay] = useState<any>(null);
  const [payForm, setPayForm] = useState<any>({});
  const [exp, setExp] = useState(false);
  const [tick, setTick] = useState(0);
  const file = useRef<HTMLInputElement>(null);
  const [proof, setProof] = useState<File | null>(null);
  const canMove = me.groups.admin || me.groups.project_manager;
  const canPay = me.groups.admin || me.groups.accountant;
  const canExpense = me.groups.admin || me.groups.project_manager || me.groups.accountant;

  const load = useCallback(async () => {
    try {
      const rec = await readRec("otm.project", pid, ["reference", "name", "partner_id", "lead_id", "quotation_id", "manager_id", "developer_ids", "start_date", "expected_end_date", "priority", "stage_id", "stage_code", "project_value", "amount_received", "amount_pending", "progress", "external_expense_total", "external_expense_paid", "internal_cost", "estimated_profit", "actual_profit", "payment_template_id", "service_code", "portal_enabled", "portal_has_password", "portal_last_login", "open_ticket_count", "open_bug_count", "bug_count", "service_due", "qc_approved_by", "qc_approved_date", "qc_note"]);
      const [m, a] = await Promise.all([
        searchRead("otm.payment.milestone", [["project_id", "=", pid]], ["name", "percentage", "expected_amount", "paid_amount", "pending_amount", "due_date", "payment_status", "gate_stage", "payment_date", "payment_method", "transaction_reference", ...(me.accounting ? ["invoice_id", "invoice_state", "invoice_payment_state", "invoice_total", "invoice_residual", "invoice_due_date"] : [])], 0, 50, "sequence, id"),
        searchRead("otm.project.activity", [["project_id", "=", pid]], ["date", "user_id", "kind", "from_stage", "to_stage", "amount", "note"], 0, 100, "date desc, id desc"),
      ]);
      setP(rec); setMs(m.records); setAudit(a.records);
    } catch (e) { setErr(errMsg(e)); }
  }, [pid, me.accounting]);
  useEffect(() => { load(); }, [load, tick]);

  const busy = useRef(false);
  async function run(fn: () => Promise<any>, ok?: string) {
    if (busy.current) return;
    busy.current = true;
    setErr(""); setMsg("");
    try { await fn(); if (ok) setMsg(ok); } catch (e) { setErr(errMsg(e)); }
    finally { try { await load(); setTick((t) => t + 1); } catch { /* shown by load */ } busy.current = false; }
  }
  async function invoicePdf(m: any) {
    setErr("");
    const win = window.open("", "_blank");
    try { const r = await callMethod("otm.payment.milestone", m.id, "get_invoice_pdf_base64"); openBase64Pdf(r.filename, r.data, win); }
    catch (e) { win?.close(); setErr(errMsg(e)); window.alert("Invoice PDF failed: " + errMsg(e)); }
  }
  async function receiptPdf(model: string, id: number) {
    setErr("");
    const win = window.open("", "_blank");
    try { const r = await callMethod(model, id, "get_receipt_pdf_base64"); openBase64Pdf(r.filename, r.data, win); }
    catch (e) { win?.close(); setErr(errMsg(e)); window.alert("Receipt failed: " + errMsg(e)); }
  }
  const invLabel = (m: any) => {
    if (!m.invoice_id) return null;
    const overdue = m.invoice_residual > 0 && m.invoice_due_date && m.invoice_due_date < new Date().toISOString().slice(0, 10);
    const st = m.invoice_state === "draft" ? "draft" : overdue ? "overdue" : m.invoice_payment_state === "paid" || m.invoice_payment_state === "in_payment" ? "paid" : m.invoice_payment_state === "partial" ? "partial" : "pending";
    return { st, label: st === "pending" ? "Not paid" : st === "draft" ? "Draft" : undefined };
  };
  const [plan, setPlan] = useState<any[] | null>(null);
  const [creds, setCreds] = useState<any>(null);
  const openPlan = () => setPlan(ms.map((m) => ({ id: m.id, name: m.name, amount: m.expected_amount, due_date: m.due_date || "", locked: m.paid_amount > 0 || !!m.invoice_id, amountLocked: !!m.invoice_id, paid: m.paid_amount })));
  const planTotal = (plan || []).reduce((a, l) => a + (Number(l.amount) || 0), 0);
  const planDiff = p ? Math.round((p.project_value - planTotal) * 100) / 100 : 0;
  const setLine = (i: number, v: any) => setPlan((pl) => (pl || []).map((l, k) => (k === i ? { ...l, ...v } : l)));
  async function savePlan() {
    await run(async () => {
      await callMethod("otm.project", pid, "action_set_payment_plan", [(plan || []).map((l) => ({ id: l.id || false, name: l.name, amount: Number(l.amount), due_date: l.due_date || false }))]);
      setPlan(null);
    }, "Payment plan updated.");
  }
  async function savePayment() {
    await run(async () => {
      const tx = await createRec("otm.payment.transaction", { milestone_id: pay.id, amount: payForm.amount, date: payForm.date, method: payForm.method, reference: payForm.reference || false, notes: payForm.notes || false });
      if (proof) {
        const att = await uploadFile("otm.payment.transaction", tx.id, proof);
        await writeRec("otm.payment.transaction", tx.id, { attachment_ids: [[4, att.id]] });
      }
      setPay(null); setProof(null);
    }, "Payment recorded.");
  }
  if (!p) return err ? <Alert>{err}</Alert> : <Spinner />;
  const stageLabel = toMap(PROJECT_STAGES)[p.stage_code] || m2oName(p.stage_id);
  const payFields: FieldDef[] = [
    { name: "amount", label: "Amount", type: "float", required: true }, { name: "date", label: "Payment Date", type: "date", required: true },
    { name: "method", label: "Payment Method", type: "select", options: METHODS, required: true }, { name: "reference", label: "Transaction Reference", type: "char" },
    { name: "notes", label: "Notes", type: "text", span: 2 },
  ];
  return (
    <div className="space-y-4">
      <PageHeader title={`${p.reference} - ${p.name}`} subtitle={`${m2oName(p.partner_id)} - Manager: ${m2oName(p.manager_id) || "-"}`} actions={<StatusBadge value={p.stage_code} label={stageLabel} />} />
      {err && <Alert>{err}</Alert>}{msg && <Alert tone="green">{msg}</Alert>}
      <WorkflowCard p={p} canMove={!!canMove} isQc={!!(me.groups.admin || me.groups.project_manager || me.groups.qc)} isDev={!!(me.groups.admin || me.groups.project_manager || me.groups.developer)}
        run={run} onQc={() => setTab("QC & Bugs")} onReq={() => setTab("Service Requests")} />
      {canMove && (
        <Card className="p-3 flex flex-wrap items-end gap-2">
          <div className="flex-1 min-w-[200px]"><Label>Move project to stage</Label>
            <Select value={p.stage_code} onChange={(e) => run(() => callMethod("otm.project", pid, "action_move_stage", [e.target.value]), "Stage updated.")}>
              {PROJECT_STAGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </Select></div>
          <Button variant="outline" onClick={() => { setTarget(p.stage_code); setReason(""); setOverride(true); }}>Override Conditions</Button>
        </Card>
      )}
      <div className="flex gap-1 overflow-x-auto border-b border-cool-light">
        {TABS.filter((t) => t !== "Purchases" || canExpense || me.groups.viewer).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`px-4 py-2.5 text-sm whitespace-nowrap border-b-2 ${tab === t ? "border-emerald text-emerald font-medium" : "border-transparent text-navy/60"}`}>{t}</button>
        ))}
      </div>

      {tab === "Overview" && (
        <div className="grid md:grid-cols-2 gap-4">
          <Card className="p-4">
            <h3 className="font-semibold mb-2">Project</h3>
            <Row k="Customer" v={m2oName(p.partner_id)} /><Row k="Original Lead" v={m2oName(p.lead_id)} /><Row k="Accepted Quotation" v={m2oName(p.quotation_id)} />
            <Row k="Payment Template" v={m2oName(p.payment_template_id)} /><Row k="Start" v={fmtDate(p.start_date)} /><Row k="Expected Completion" v={fmtDate(p.expected_end_date)} />
            {p.service_due > 0 && <Row k="Service charges to collect" v={money(p.service_due, cur)} />}
            <div className="pt-2"><Label>Completion</Label><Progress value={p.progress} /></div>
          </Card>
          <Card className="p-4 space-y-2 md:col-span-2">
            <h3 className="font-semibold">Customer Portal & Support</h3>
            <Row k="Service Code" v={<span className="font-mono font-semibold">{p.service_code || "-"}</span>} />
            <Row k="Portal login" v={!p.portal_has_password ? <Badge tone="amber">No password set yet</Badge> : p.portal_enabled ? <Badge tone="green">Enabled</Badge> : <Badge tone="red">Disabled</Badge>} />
            <Row k="Last customer login" v={p.portal_last_login ? String(p.portal_last_login).slice(0, 16) : "-"} />
            <Row k="Open support tickets" v={p.open_ticket_count} />
            {canMove && <div className="flex flex-wrap gap-2 pt-1">
              <Button size="sm" onClick={() => run(async () => { setCreds(await callMethod("otm.project", pid, "action_reset_portal_password")); }, "")}>{p.portal_has_password ? "Reset Portal Password" : "Set Portal Password"}</Button>
              <Button size="sm" variant="outline" onClick={() => run(() => callMethod("otm.project", pid, "action_set_portal_enabled", [!p.portal_enabled]), "Portal access updated.")}>{p.portal_enabled ? "Disable Portal" : "Enable Portal"}</Button>
            </div>}
          </Card>
          <Card className="p-4">
            <h3 className="font-semibold mb-2">Money</h3>
            <Row k="Total Project Cost (value)" v={money(p.project_value, cur)} /><Row k="Total Amount Received" v={money(p.amount_received, cur)} />
            <Row k="Pending Amount" v={<span className="text-red-600">{money(p.amount_pending, cur)}</span>} />
            <Row k="External Expenses (approved)" v={money(p.external_expense_total, cur)} /><Row k="Internal Development Cost" v={money(p.internal_cost, cur)} />
            <Row k="Estimated Profit" v={<span className={p.estimated_profit < 0 ? "text-red-600" : "text-emerald"}>{money(p.estimated_profit, cur)}</span>} />
            <Row k="Actual Profit (received - paid costs)" v={<span className={p.actual_profit < 0 ? "text-red-600" : "text-emerald"}>{money(p.actual_profit, cur)}</span>} />
          </Card>
        </div>
      )}

      {tab === "Payments" && (
        <div className="space-y-3">
          {ms.map((m) => (
            <Card key={m.id} className="p-4 space-y-2">
              <div className="flex flex-wrap justify-between items-center gap-2">
                <div><div className="font-semibold">{m.name} <span className="text-navy/50 font-normal">({m.percentage}%)</span></div>
                  <div className="text-xs text-navy/60">Due {fmtDate(m.due_date) || "-"}{m.gate_stage && ` - required before ${toMap(PROJECT_STAGES)[m.gate_stage]}`}</div></div>
                <StatusBadge value={m.payment_status} />
              </div>
              <div className="grid grid-cols-3 gap-2 text-sm">
                <div><div className="text-xs text-navy/60">Expected</div>{money(m.expected_amount, cur)}</div>
                <div><div className="text-xs text-navy/60">Paid</div><span className="text-emerald">{money(m.paid_amount, cur)}</span></div>
                <div><div className="text-xs text-navy/60">Pending</div>{money(m.pending_amount, cur)}</div>
              </div>
              <Progress value={m.expected_amount ? (m.paid_amount / m.expected_amount) * 100 : 0} />
              {me.accounting && (
                <div className="flex flex-wrap items-center gap-2 rounded-lg bg-emerald-soft/60 border border-emerald/30 px-3 py-2 text-sm">
                  <FileText size={15} className="text-emerald" />
                  {m.invoice_id ? (<>
                    <span className="font-medium">{m2oName(m.invoice_id)}</span>
                    <StatusBadge value={invLabel(m)!.st} label={invLabel(m)!.label} />
                    <span className="text-navy/60">Total {money(m.invoice_total, cur)} - Due {money(m.invoice_residual, cur)}</span>
                    <Button size="sm" variant="outline" className="ml-auto" onClick={() => invoicePdf(m)}>Invoice PDF</Button>
                    {canPay && <Button size="sm" variant="outline" onClick={() => { if (window.confirm(`Cancel invoice ${m2oName(m.invoice_id)}? It stays in Accounting as Cancelled and this milestone can be invoiced again.`)) run(() => callMethod("otm.payment.milestone", m.id, "action_cancel_invoice"), "Invoice cancelled."); }}>Cancel Invoice</Button>}
                  </>) : (<>
                    <span className="text-navy/70">Not invoiced yet</span>
                    {canPay && <Button size="sm" className="ml-auto" onClick={() => run(() => callMethod("otm.payment.milestone", m.id, "action_create_invoice"), "Invoice created in Accounting.")}>Create Invoice</Button>}
                  </>)}
                </div>
              )}
              {canPay && m.payment_status !== "paid" && <Button size="sm" onClick={() => { setPay(m); setPayForm({ amount: m.pending_amount, date: new Date().toISOString().slice(0, 10), method: "bank" }); }}><Plus size={14} /> Record Payment</Button>}
            </Card>
          ))}
          <div className="flex items-center justify-between pt-2">
            <h3 className="font-semibold">Payment History</h3>
            {canPay && <Button size="sm" variant="outline" onClick={openPlan}><Pencil size={14} /> Edit Payment Plan</Button>}
            {me.accounting && canPay && <Button size="sm" variant="outline" onClick={() => run(async () => { for (const m of ms) if (m.invoice_id) await callMethod("otm.payment.milestone", m.id, "action_sync_accounting"); }, "Synced with Accounting.")}><RefreshCw size={14} /> Sync from Accounting</Button>}
          </div>
          <DataList model="otm.payment.transaction" domain={[["project_id", "=", pid]]} reloadKey={tick} currency={cur} order="date desc, id desc" empty="No payments recorded yet." rowActions={(r) => <Button size="sm" variant="outline" onClick={() => receiptPdf("otm.payment.transaction", r.id)}>Receipt</Button>}
            columns={[{ key: "date", label: "Date", type: "date" }, { key: "milestone_id", label: "Milestone", type: "m2o" }, { key: "amount", label: "Amount", type: "money" }, { key: "method", label: "Method", type: "badge", selection: toMap(METHODS) }, { key: "reference", label: "Reference" }]} />
          <h3 className="font-semibold pt-3">Service Charges (VPS, domain etc. billed to customer)</h3>
          <RequestBoard projectId={pid} billedOnly onChanged={() => { setTick((x) => x + 1); load(); }} />
          <h3 className="font-semibold pt-1">Service Charge Collections</h3>
          <DataList model="otm.service.collection" domain={[["project_id", "=", pid]]} reloadKey={tick} currency={cur} order="date desc, id desc" empty="No service charge collected yet." rowActions={(r) => <Button size="sm" variant="outline" onClick={() => receiptPdf("otm.service.collection", r.id)}>Receipt</Button>}
            columns={[{ key: "date", label: "Date", type: "date" }, { key: "request_id", label: "Service", type: "m2o" }, { key: "amount", label: "Amount", type: "money" }, { key: "method", label: "Method", type: "badge", selection: toMap(METHODS) }, { key: "reference", label: "Reference" }]} />
        </div>
      )}
      {tab === "Tasks" && <TaskBoard projectId={pid} />}
      {tab === "QC & Bugs" && <div className="space-y-3"><QcPanel p={p} isQc={!!(me.groups.admin || me.groups.project_manager || me.groups.qc)} onChanged={load} /><BugBoard projectId={pid} /></div>}
      {tab === "Service Requests" && <RequestBoard projectId={pid} />}
      {tab === "Modules" && <ModuleBoard projectId={pid} />}
      {tab === "Purchases" && (
        <div className="space-y-3">
          {canExpense && <div className="flex justify-end"><Button size="sm" onClick={() => setExp(true)}><Plus size={14} /> External Purchase</Button></div>}
          <DataList model="otm.project.expense" domain={[["project_id", "=", pid]]} reloadKey={tick} currency={cur} empty="No external purchases."
            columns={[{ key: "purchase_date", label: "Date", type: "date" }, { key: "category_id", label: "Category", type: "m2o" }, { key: "name", label: "Purchase" }, { key: "total_amount", label: "Total", type: "money" }, { key: "approval_status", label: "Approval", type: "badge" }, { key: "payment_status", label: "Payment", type: "badge" }]}
            rowActions={(r, reload) => (
              <div className="flex gap-1.5 flex-wrap">
                {["draft", "rejected"].includes(r.approval_status) && canExpense && <Button size="sm" variant="outline" onClick={async () => { try { await callMethod("otm.project.expense", r.id, "action_submit"); reload(); await load(); } catch (e) { setErr(errMsg(e)); } }}>Submit</Button>}
                {canExpense && r.approval_status === "pending" && <Button size="sm" onClick={async () => { try { await callMethod("otm.project.expense", r.id, "action_approve"); reload(); await load(); } catch (e) { setErr(errMsg(e)); } }}>Approve</Button>}
                {canExpense && r.approval_status === "approved" && r.payment_status !== "paid" && <Button size="sm" variant="outline" onClick={async () => { try { await callMethod("otm.project.expense", r.id, "action_mark_paid"); reload(); await load(); } catch (e) { setErr(errMsg(e)); } }}>Mark Paid</Button>}
              </div>
            )} />
        </div>
      )}
      {tab === "Services" && <ServiceBoard projectId={pid} />}
      {tab === "Audit Trail" && (
        <Card className="p-2">
          {audit.map((a) => (
            <div key={a.id} className="px-2 py-2 border-t first:border-0 border-cool-light text-sm">
              <div className="flex justify-between gap-2"><span><Badge tone={a.kind === "override" ? "red" : a.kind === "payment" ? "green" : "blue"}>{a.kind}</Badge> {a.from_stage && `${a.from_stage} -> `}{a.to_stage}{a.kind === "payment" && ` ${money(a.amount, cur)}`}</span><span className="text-xs text-cool whitespace-nowrap">{fmtDate(a.date)} - {m2oName(a.user_id)}</span></div>
              {a.note && <p className="text-navy/70">{a.note}</p>}
            </div>
          ))}
        </Card>
      )}

      <Modal open={override} onClose={() => setOverride(false)} title="Override Stage Conditions">
        <div className="space-y-3">
          <Alert tone="amber">Skips payment and completion checks. The reason and your name are saved in the audit trail.</Alert>
          <div><Label>Move to</Label><Select value={target} onChange={(e) => setTarget(e.target.value)}>{PROJECT_STAGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></div>
          <div><Label>Reason *</Label><Textarea value={reason} onChange={(e) => setReason(e.target.value)} /></div>
          <Button variant="danger" className="w-full" disabled={reason.trim().length < 5}
            onClick={() => run(async () => { await callMethod("otm.project", pid, "action_override_stage", [target, reason]); setOverride(false); }, "Override applied and logged.")}>Apply Override</Button>
        </div>
      </Modal>
      <Modal open={!!creds} onClose={() => setCreds(null)} title="Customer Portal Login">
        {creds && (() => {
          const url = `${typeof window !== "undefined" ? window.location.origin : ""}/portal/login`;
          const text = `Otomater customer portal\nWebsite: ${url}\nService Code: ${creds.service_code}\nPassword: ${creds.password}\nUse it to track your project and raise support requests.`;
          return (
            <div className="space-y-3">
              <Alert tone="amber">Copy the password now. It is stored encrypted and cannot be shown again (reset to get a new one).</Alert>
              <pre className="whitespace-pre-wrap rounded-lg bg-soft p-3 text-sm">{text}</pre>
              <div className="flex gap-2">
                <Button className="flex-1" onClick={() => { navigator.clipboard?.writeText(text); setMsg("Copied."); }}>Copy</Button>
                <a className="flex-1" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer"><Button variant="outline" className="w-full">Share on WhatsApp</Button></a>
              </div>
            </div>
          );
        })()}
      </Modal>
      <Modal open={!!plan} onClose={() => setPlan(null)} title="Edit Payment Plan" wide>
        {plan && p && (
          <div className="space-y-3">
            <div className="text-xs text-navy/60">Project value {money(p.project_value, cur)}. Amounts must add up to it. Rows with a payment or invoice cannot be deleted; invoiced rows keep their amount.</div>
            {plan.map((l, i) => (
              <div key={i} className="grid grid-cols-2 md:grid-cols-12 gap-2 rounded-lg border border-emerald/30 p-2 items-end">
                <div className="col-span-2 md:col-span-4"><Label>Milestone</Label><Input value={l.name} onChange={(e) => setLine(i, { name: e.target.value })} /></div>
                <div className="md:col-span-3"><Label>Amount</Label><Input type="number" inputMode="decimal" disabled={l.amountLocked} value={l.amount} onChange={(e) => setLine(i, { amount: e.target.value })} /></div>
                <div className="md:col-span-1 text-xs text-navy/60 pb-2">{p.project_value ? ((Number(l.amount) || 0) * 100 / p.project_value).toFixed(1) : 0}%</div>
                <div className="md:col-span-3"><Label>Due date</Label><Input type="date" value={l.due_date || ""} onChange={(e) => setLine(i, { due_date: e.target.value })} /></div>
                <div className="md:col-span-1 flex justify-end"><button aria-label="Remove" disabled={l.locked} className="p-2 text-red-600 disabled:opacity-30" onClick={() => setPlan(plan.filter((_, k) => k !== i))}><Trash2 size={16} /></button></div>
                {l.paid > 0 && <div className="col-span-2 md:col-span-12 text-xs text-emerald">Received so far: {money(l.paid, cur)}</div>}
              </div>
            ))}
            <div className="flex items-center justify-between">
              <Button size="sm" variant="outline" onClick={() => setPlan([...plan, { name: "", amount: planDiff > 0 ? planDiff : 0, due_date: "" }])}><Plus size={14} /> Add milestone</Button>
              <span className={`text-sm font-semibold ${planDiff === 0 ? "text-emerald" : "text-red-600"}`}>{planDiff === 0 ? "Total matches" : planDiff > 0 ? `${money(planDiff, cur)} still to allocate` : `${money(-planDiff, cur)} over`}</span>
            </div>
            <Button className="w-full" disabled={planDiff !== 0 || plan.some((l) => !l.name || !(Number(l.amount) > 0))} onClick={savePlan}>Save Payment Plan</Button>
          </div>
        )}
      </Modal>
      <Modal open={!!pay} onClose={() => setPay(null)} title={`Record Payment - ${pay?.name || ""}`}>
        {pay && (
          <div className="space-y-3">
            {me.accounting && (pay.invoice_id
              ? <Alert tone="green">This payment is posted in Accounting and reconciled with invoice {m2oName(pay.invoice_id)}.</Alert>
              : <Alert tone="amber">No invoice yet. Create the invoice first, otherwise this payment is NOT posted in Accounting.</Alert>)}
            <FieldGrid fields={payFields} values={payForm} onChange={(n, x) => setPayForm((s: any) => ({ ...s, [n]: x }))} />
            <div>
              <Label>Payment Proof (photo / PDF)</Label>
              <input ref={file} type="file" accept="image/*,application/pdf" capture="environment" className="hidden" onChange={(e) => setProof(e.target.files?.[0] || null)} />
              <Button variant="outline" size="sm" onClick={() => file.current?.click()}><Paperclip size={14} /> {proof ? proof.name : "Attach / Take photo"}</Button>
            </div>
            <Button className="w-full" onClick={savePayment}>Save Payment</Button>
          </div>
        )}
      </Modal>
      <Modal open={exp} onClose={() => setExp(false)} title="New External Purchase" wide>
        <RecordForm model="otm.project.expense" fields={expenseFields.map((f) => (f.name === "project_id" ? { ...f, readonly: true } : f))}
          defaults={{ project_id: [pid, ""], purchase_date: new Date().toISOString().slice(0, 10), tax_amount: 0 }} extra={{ project_id: pid }}
          onCancel={() => setExp(false)} onSaved={() => { setExp(false); setTick((t) => t + 1); load(); }} />
      </Modal>
    </div>
  );
}
