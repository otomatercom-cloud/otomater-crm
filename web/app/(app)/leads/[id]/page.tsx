"use client";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { FieldGrid, loadValues, M2OSelect, toVals } from "@/components/fields";
import { useMe } from "@/components/shell";
import { Alert, Badge, Button, Card, Label, Modal, PageHeader, Spinner, StatusBadge, Textarea } from "@/components/ui";
import { callMethod, errMsg, fmtDate, readRec, searchRead, writeRec, createRec, m2oName, money } from "@/lib/api";
import { activityFields, leadFields } from "@/lib/entities";
import { QUALITY, QSTATE, toMap } from "@/lib/constants";
import { RecordForm } from "@/components/fields";

export default function LeadDetail() {
  const { id } = useParams<{ id: string }>();
  const lid = Number(id);
  const router = useRouter();
  const me = useMe();
  const fields = leadFields();
  const [lead, setLead] = useState<any>(null);
  const [vals, setVals] = useState<any>(null);
  const [stages, setStages] = useState<any[]>([]);
  const [acts, setActs] = useState<any[]>([]);
  const [quotes, setQuotes] = useState<any[]>([]);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [lost, setLost] = useState(false);
  const [reason, setReason] = useState<any>(false);
  const [note, setNote] = useState("");
  const [addAct, setAddAct] = useState(false);
  const canEdit = me.groups.admin || me.groups.sales_manager || me.groups.sales_exec;

  const load = useCallback(async () => {
    try {
      const [l, v, st, ac, qs] = await Promise.all([
        readRec("otm.lead", lid, ["name", "stage_id", "stage_code", "quality", "lost_reason_id", "project_id", "quotation_count", "next_followup_date"]),
        loadValues("otm.lead", lid, fields),
        searchRead("otm.pipeline.stage", [], ["name", "code"], 0, 50, "sequence"),
        searchRead("otm.lead.activity", [["lead_id", "=", lid]], ["kind", "summary", "details", "date", "followup_date", "user_id"], 0, 100, "date desc"),
        searchRead("otm.quotation", [["lead_id", "=", lid]], ["name", "state", "total", "quote_date"], 0, 50, "id desc"),
      ]);
      setLead(l); setVals(v); setStages(st.records); setActs(ac.records); setQuotes(qs.records);
    } catch (e) { setErr(errMsg(e)); }
  }, [lid]);
  useEffect(() => { load(); }, [load]);

  async function run(fn: () => Promise<any>, ok?: string) {
    setErr(""); setMsg("");
    try { await fn(); if (ok) setMsg(ok); await load(); } catch (e) { setErr(errMsg(e)); }
  }
  if (!lead || !vals) return err ? <Alert>{err}</Alert> : <Spinner />;
  const stageCode = lead.stage_code;
  const early = ["new", "contacted", "requirement", "qualified"].includes(stageCode);
  return (
    <div className="space-y-4 max-w-5xl">
      <PageHeader title={`${lead.name} - ${vals.contact_name}`} subtitle={vals.company_name || ""} actions={<>
        {canEdit && !["lost", "confirmed"].includes(stageCode) && <Button variant="outline" onClick={() => setLost(true)}>Mark Lost</Button>}
        {canEdit && !early && stageCode !== "lost" && stageCode !== "confirmed" && (
          <Button onClick={() => run(async () => { const r = await callMethod("otm.lead", lid, "api_new_quotation"); router.push(`/quotations/${r.id}`); })}>New Quotation</Button>
        )}
        {lead.project_id && <Link href={`/projects/${lead.project_id[0]}`}><Button variant="outline">Open Project</Button></Link>}
      </>} />
      {err && <Alert>{err}</Alert>}{msg && <Alert tone="green">{msg}</Alert>}

      <Card className="p-3 space-y-3">
        <div>
          <Label>Pipeline Status</Label>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {stages.filter((s) => s.code !== "lost").map((s) => (
              <button key={s.id} disabled={!canEdit || s.code === "confirmed" || stageCode === "confirmed" || stageCode === "lost"}
                onClick={() => run(() => callMethod("otm.lead", lid, "action_set_stage", [s.code]))}
                className={`shrink-0 rounded-full px-3 py-1.5 text-xs border min-h-[36px] ${lead.stage_id?.[0] === s.id ? "bg-emerald text-white border-emerald" : "bg-white border-cool text-navy disabled:opacity-60"}`}>{s.name}</button>
            ))}
            {stageCode === "lost" && <Badge tone="gray">Lost: {m2oName(lead.lost_reason_id)}</Badge>}
          </div>
          {stageCode !== "confirmed" && <p className="text-xs text-cool mt-1">Confirmed is set automatically when the customer accepts a quotation.</p>}
        </div>
        <div>
          <Label>Lead Quality (separate from pipeline)</Label>
          <div className="flex gap-2">
            {QUALITY.filter(([k]) => (lead.stage_code === "confirmed" ? k === "won" : k !== "lost" && k !== "won")).map(([k, l]) => (
              <Button key={k} size="sm" disabled={!canEdit} variant={lead.quality === k ? "primary" : "outline"} onClick={() => run(() => callMethod("otm.lead", lid, "action_set_quality", [k]))}>{l}</Button>
            ))}
          </div>
        </div>
      </Card>

      <Card className="p-4 space-y-3">
        <h3 className="font-semibold">Lead Details</h3>
        <FieldGrid fields={fields} values={vals} disabled={!canEdit} onChange={(n, x) => setVals((s: any) => ({ ...s, [n]: x }))} />
        {canEdit && <div className="flex justify-end"><Button onClick={() => run(() => writeRec("otm.lead", lid, toVals(vals, fields)), "Saved.")}>Save</Button></div>}
      </Card>

      <Card className="p-4">
        <div className="flex justify-between items-center mb-3"><h3 className="font-semibold">Quotations</h3></div>
        {quotes.length === 0 ? <p className="text-sm text-cool">No quotations yet.</p> : quotes.map((q) => (
          <Link key={q.id} href={`/quotations/${q.id}`} className="flex justify-between items-center py-2 border-t first:border-0 border-cool-light text-sm">
            <span className="font-medium text-emerald">{q.name}</span><span className="flex items-center gap-3">{money(q.total)}<StatusBadge value={q.state} label={toMap(QSTATE)[q.state]} /></span>
          </Link>
        ))}
      </Card>

      <Card className="p-4">
        <div className="flex justify-between items-center mb-3">
          <h3 className="font-semibold">Activity History</h3>
          {canEdit && <Button size="sm" onClick={() => setAddAct(true)}>Add Note / Call / Meeting</Button>}
        </div>
        {lead.next_followup_date && <p className="text-sm mb-2">Next follow-up: <b>{fmtDate(lead.next_followup_date)}</b></p>}
        {acts.length === 0 ? <p className="text-sm text-cool">No activity yet.</p> : acts.map((a) => (
          <div key={a.id} className="border-t first:border-0 border-cool-light py-2 text-sm">
            <div className="flex justify-between"><span><Badge>{a.kind}</Badge> <b className="ml-1">{a.summary}</b></span><span className="text-xs text-cool">{fmtDate(a.date)} - {m2oName(a.user_id)}</span></div>
            {a.details && <p className="text-navy/70 mt-1">{a.details}</p>}
            {a.followup_date && <p className="text-xs text-emerald">Follow-up: {fmtDate(a.followup_date)}</p>}
          </div>
        ))}
      </Card>

      <Modal open={lost} onClose={() => setLost(false)} title="Mark Lead Lost">
        <div className="space-y-3">
          <div><Label>Lost Reason *</Label><M2OSelect relation="otm.lost.reason" value={reason} onChange={setReason} /></div>
          <div><Label>Notes</Label><Textarea value={note} onChange={(e) => setNote(e.target.value)} /></div>
          <Button variant="danger" className="w-full" disabled={!reason}
            onClick={() => run(async () => { await callMethod("otm.lead", lid, "action_mark_lost", [reason[0], note || false]); setLost(false); })}>Confirm Lost</Button>
        </div>
      </Modal>
      <Modal open={addAct} onClose={() => setAddAct(false)} title="Add Activity">
        <RecordForm model="otm.lead.activity" fields={activityFields} defaults={{ kind: "note" }} extra={{ lead_id: lid }}
          onCancel={() => setAddAct(false)} onSaved={() => { setAddAct(false); load(); }} />
      </Modal>
    </div>
  );
}
