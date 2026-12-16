"use client";
import { Download, Mail, MessageCircle, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { FieldGrid, FieldDef, M2OSelect, M2MSelect, loadValues, toVals } from "@/components/fields";
import { useMe } from "@/components/shell";
import { Alert, Button, Card, Input, Label, Modal, PageHeader, Select, Spinner, StatusBadge, Textarea } from "@/components/ui";
import { callMethod, downloadBase64, errMsg, fmtDate, m2oId, money, readRec, searchRead, writeRec, createRec } from "@/lib/api";
import { QSTATE, toMap } from "@/lib/constants";

type Line = { id?: number; product_id: any; description: string; scope: string; quantity: number; unit_price: number; discount: number; tax_pct: number };
const editable = (s: string) => ["draft", "submitted", "sent", "viewed"].includes(s);
const termFields: FieldDef[] = [
  { name: "validity_date", label: "Quotation Validity", type: "date" },
  { name: "payment_terms", label: "Payment Terms", type: "text", span: 2 },
  { name: "scope_summary", label: "Scope of Work (overall)", type: "text", span: 2 },
  { name: "internal_notes", label: "Internal Notes", type: "text", span: 2 },
];

export default function QuotationDetail() {
  const { id } = useParams<{ id: string }>();
  const qid = Number(id);
  const router = useRouter();
  const me = useMe();
  const [q, setQ] = useState<any>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [vals, setVals] = useState<any>({});
  const [comm, setComm] = useState<any[]>([]);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [convert, setConvert] = useState(false);
  const [cv, setCv] = useState<any>({});
  const canSales = me.groups.admin || me.groups.sales_manager || me.groups.sales_exec;
  const canProject = me.groups.admin || me.groups.sales_manager || me.groups.project_manager;

  const load = useCallback(async () => {
    try {
      const rec = await readRec("otm.quotation", qid, ["name", "state", "lead_id", "customer_name", "customer_company", "customer_mobile", "customer_email", "subtotal", "discount_total", "tax_total", "total", "project_id", "accepted_date", "line_ids", "communication_ids", "currency_id", "parent_id", "include_gst"]);
      const ls = rec.line_ids.length ? (await searchRead("otm.quotation.line", [["quotation_id", "=", qid]], ["product_id", "description", "scope", "quantity", "unit_price", "discount", "tax_pct"], 0, 200, "sequence, id")).records : [];
      const cm = (await searchRead("otm.quotation.comm", [["quotation_id", "=", qid]], ["channel", "date", "note", "user_id"], 0, 50, "date desc")).records;
      setQ(rec); setLines(ls); setComm(cm);
      setVals(await loadValues("otm.quotation", qid, termFields));
    } catch (e) { setErr(errMsg(e)); }
  }, [qid]);
  useEffect(() => { load(); }, [load]);

  async function act(fn: () => Promise<any>, ok?: string) {
    setBusy(true); setErr(""); setMsg("");
    try { await fn(); if (ok) setMsg(ok); await load(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }
  async function save() {
    await act(async () => {
      const cmds: any[] = [];
      const orig = (await searchRead("otm.quotation.line", [["quotation_id", "=", qid]], ["id"], 0, 500)).records.map((r: any) => r.id);
      const keep = new Set(lines.filter((l) => l.id).map((l) => l.id));
      orig.filter((x: number) => !keep.has(x)).forEach((x: number) => cmds.push([2, x, 0]));
      lines.forEach((l) => {
        const v = { product_id: m2oId(l.product_id), description: l.description || false, scope: l.scope || false, quantity: l.quantity, unit_price: l.unit_price, discount: l.discount, tax_pct: l.tax_pct };
        cmds.push(l.id ? [1, l.id, v] : [0, 0, v]);
      });
      await writeRec("otm.quotation", qid, { ...toVals(vals, termFields), include_gst: q.include_gst !== false, line_ids: cmds });
    }, "Quotation saved.");
  }
  if (!q) return err ? <Alert>{err}</Alert> : <Spinner />;
  const ed = editable(q.state) && canSales;
  const cur = me.currency;
  const gross = lines.reduce((a, l) => a + l.quantity * l.unit_price, 0);
  const disc = lines.reduce((a, l) => a + (l.quantity * l.unit_price * l.discount) / 100, 0);
  const gst = q.include_gst !== false;
  const tax = !gst ? 0 : lines.reduce((a, l) => a + ((l.quantity * l.unit_price * (1 - l.discount / 100)) * l.tax_pct) / 100, 0);
  const setLine = (i: number, p: Partial<Line>) => setLines((ls) => ls.map((l, k) => (k === i ? { ...l, ...p } : l)));
  async function pickProduct(i: number, p: any) {
    setLine(i, { product_id: p });
    if (p) {
      const r = await readRec("otm.product", p[0], ["default_price", "description"]);
      setLine(i, { product_id: p, unit_price: r.default_price, description: r.description || p[1] });
    }
  }
  async function openConvert() {
    const t = await searchRead("otm.payment.template", [], ["name"], 0, 1, "sequence");
    setCv({ project_name: `${q.customer_company || q.customer_name} - project`, payment_template_id: t.records[0] ? [t.records[0].id, t.records[0].name] : false, manager_id: false, developer_ids: [], start_date: false, expected_end_date: false, first_due_date: false, priority: "1" });
    setConvert(true);
  }
  const cvFields: FieldDef[] = [
    { name: "project_name", label: "Project Name", type: "char", required: true },
    { name: "payment_template_id", label: "Payment Template", type: "m2o", relation: "otm.payment.template", required: true },
    { name: "manager_id", label: "Project Manager", type: "m2o", relation: "res.users" },
    { name: "developer_ids", label: "Development Team", type: "m2m", relation: "res.users" },
    { name: "start_date", label: "Start Date", type: "date" }, { name: "expected_end_date", label: "Expected Completion", type: "date" },
    { name: "first_due_date", label: "Advance Due Date", type: "date" },
  ];
  return (
    <div className="space-y-4 max-w-5xl">
      <PageHeader title={q.name} subtitle={`${q.customer_company || ""} ${q.customer_name || ""}`} actions={<>
        <StatusBadge value={q.state} label={toMap(QSTATE)[q.state]} />
        <Link href={`/leads/${q.lead_id[0]}`}><Button variant="outline" size="sm">Lead</Button></Link>
      </>} />
      {err && <Alert>{err}</Alert>}{msg && <Alert tone="green">{msg}</Alert>}
      <Card className="p-3 flex flex-wrap gap-2">
        {canSales && q.state === "draft" && <Button disabled={busy} onClick={() => act(async () => { await save(); await callMethod("otm.quotation", qid, "action_submit"); }, "Submitted.")}>Submit</Button>}
        {canSales && ["draft", "submitted", "sent", "viewed"].includes(q.state) && <>
          <Button variant="outline" disabled={busy} onClick={() => act(() => callMethod("otm.quotation", qid, "action_send_email"), "Email sent.")}><Mail size={16} /> Email</Button>
          <Button variant="outline" disabled={busy} onClick={() => act(async () => { const r = await callMethod("otm.quotation", qid, "action_send_whatsapp"); if (r?.url) window.open(r.url, "_blank"); }, "WhatsApp prepared.")}><MessageCircle size={16} /> WhatsApp</Button>
        </>}
        <Button variant="outline" disabled={busy} onClick={() => act(async () => { const r = await callMethod("otm.quotation", qid, "get_pdf_base64"); downloadBase64(r.filename, r.data, "application/pdf"); })}><Download size={16} /> PDF</Button>
        {canSales && ["sent", "viewed"].includes(q.state) && <Button variant="outline" disabled={busy} onClick={() => act(() => callMethod("otm.quotation", qid, "action_resend"), "Resent by email.")}>Resend</Button>}
        {canSales && ["submitted", "sent", "viewed"].includes(q.state) && <>
          <Button disabled={busy} onClick={() => act(() => callMethod("otm.quotation", qid, "action_accept"), "Accepted - lead confirmed.")}>Customer Accepted</Button>
          <Button variant="outline" disabled={busy} onClick={() => act(() => callMethod("otm.quotation", qid, "action_reject"), "Marked rejected.")}>Rejected</Button>
        </>}
        {canSales && !["draft", "accepted", "revised"].includes(q.state) && <Button variant="outline" disabled={busy} onClick={() => act(async () => { const r = await callMethod("otm.quotation", qid, "api_revise"); router.push(`/quotations/${r.id}`); })}>Revise</Button>}
        {canProject && q.state === "accepted" && !q.project_id && <Button disabled={busy} onClick={openConvert}>Create Project</Button>}
        {q.project_id && <Link href={`/projects/${q.project_id[0]}`}><Button variant="outline">Open Project</Button></Link>}
      </Card>

      <Card className="p-4">
        <div className="flex justify-between items-center mb-3"><div className="flex items-center gap-3"><h3 className="font-semibold">Products & Services</h3>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-emerald" disabled={!ed} checked={gst}
            onChange={(e) => { setQ({ ...q, include_gst: e.target.checked }); setLines((ls) => ls.map((l) => ({ ...l, tax_pct: e.target.checked ? l.tax_pct || 18 : 0 }))); }} /> Include GST</label></div>
          {ed && <Button size="sm" variant="outline" onClick={() => setLines([...lines, { product_id: false, description: "", scope: "", quantity: 1, unit_price: 0, discount: 0, tax_pct: gst ? 18 : 0 }])}><Plus size={14} /> Line</Button>}</div>
        <div className="space-y-3">
          {lines.map((l, i) => (
            <div key={i} className="rounded-lg border border-cool-light p-3 grid grid-cols-2 md:grid-cols-6 gap-2">
              <div className="col-span-2 md:col-span-2"><Label>Product</Label><M2OSelect relation="otm.product" value={l.product_id} disabled={!ed} onChange={(p) => pickProduct(i, p)} /></div>
              <div className="col-span-2 md:col-span-4"><Label>Description</Label><Input disabled={!ed} value={l.description || ""} onChange={(e) => setLine(i, { description: e.target.value })} /></div>
              <div className="col-span-2 md:col-span-6"><Label>Scope of Work</Label><Input disabled={!ed} value={l.scope || ""} onChange={(e) => setLine(i, { scope: e.target.value })} /></div>
              <div><Label>Qty</Label><Input type="number" inputMode="decimal" disabled={!ed} value={l.quantity} onChange={(e) => setLine(i, { quantity: Number(e.target.value) })} /></div>
              <div><Label>Unit Price</Label><Input type="number" inputMode="decimal" disabled={!ed} value={l.unit_price} onChange={(e) => setLine(i, { unit_price: Number(e.target.value) })} /></div>
              <div><Label>Discount %</Label><Input type="number" inputMode="decimal" disabled={!ed} value={l.discount} onChange={(e) => setLine(i, { discount: Number(e.target.value) })} /></div>
              {gst && <div><Label>Tax %</Label><Input type="number" inputMode="decimal" disabled={!ed} value={l.tax_pct} onChange={(e) => setLine(i, { tax_pct: Number(e.target.value) })} /></div>}
              <div className="col-span-2 flex items-end justify-between"><span className="font-medium tabular-nums">{money(l.quantity * l.unit_price * (1 - l.discount / 100) * (1 + (gst ? l.tax_pct : 0) / 100), cur)}</span>
                {ed && <button aria-label="Remove line" className="p-2 text-red-600" onClick={() => setLines(lines.filter((_, k) => k !== i))}><Trash2 size={16} /></button>}</div>
            </div>
          ))}
          {lines.length === 0 && <p className="text-sm text-cool">No lines yet.</p>}
        </div>
        <div className="mt-4 ml-auto w-full md:w-72 text-sm space-y-1">
          <div className="flex justify-between"><span>Gross</span><span>{money(gross, cur)}</span></div>
          <div className="flex justify-between"><span>Discount</span><span>- {money(disc, cur)}</span></div>
          {gst && <div className="flex justify-between"><span>Tax (GST)</span><span>{money(tax, cur)}</span></div>}
          <div className="flex justify-between font-semibold text-base border-t border-cool-light pt-1"><span>Grand Total</span><span>{money(gross - disc + tax, cur)}</span></div>
          <p className="text-[11px] text-cool">Preview. Odoo calculates the saved totals.</p>
        </div>
      </Card>

      <Card className="p-4 space-y-3">
        <h3 className="font-semibold">Terms</h3>
        <FieldGrid fields={termFields} values={vals} disabled={!ed} onChange={(n, x) => setVals((s: any) => ({ ...s, [n]: x }))} />
        {ed && <div className="flex justify-end"><Button disabled={busy} onClick={save}>Save Quotation</Button></div>}
      </Card>

      <Card className="p-4">
        <h3 className="font-semibold mb-2">Communication History</h3>
        {comm.length === 0 ? <p className="text-sm text-cool">Nothing sent yet.</p> : comm.map((c) => (
          <div key={c.id} className="flex justify-between border-t first:border-0 border-cool-light py-2 text-sm"><span><b className="capitalize">{c.channel}</b> {c.note}</span><span className="text-xs text-cool">{fmtDate(c.date)}</span></div>
        ))}
      </Card>

      <Modal open={convert} onClose={() => setConvert(false)} title="Create Project from Quotation" wide>
        <div className="space-y-3">
          <FieldGrid fields={cvFields} values={cv} onChange={(n, x) => setCv((s: any) => ({ ...s, [n]: x }))} />
          <p className="text-xs text-navy/60">Milestone amounts are calculated by Odoo from the accepted quotation total ({money(q.total, cur)}).</p>
          <Button className="w-full" disabled={busy || !cv.payment_template_id} onClick={() => act(async () => {
            const r = await callMethod("otm.quotation.convert.wizard", false, "api_convert", [{ quotation_id: qid, project_name: cv.project_name, payment_template_id: m2oId(cv.payment_template_id), manager_id: m2oId(cv.manager_id), developer_ids: [[6, 0, (cv.developer_ids || []).map((p: any) => p[0])]], start_date: cv.start_date || false, expected_end_date: cv.expected_end_date || false, first_due_date: cv.first_due_date || false }]);
            router.push(`/projects/${r.id}`);
          })}>Create Project</Button>
        </div>
      </Modal>
    </div>
  );
}
