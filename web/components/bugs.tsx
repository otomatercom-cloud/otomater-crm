"use client";
import { Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { FieldDef, RecordForm } from "@/components/fields";
import { useMe } from "@/components/shell";
import { Alert, Badge, Button, Card, Label, Modal, Spinner, Textarea } from "@/components/ui";
import { callMethod, errMsg, fmtDate, m2oName, readRec, searchRead } from "@/lib/api";
import { toMap } from "@/lib/constants";

const STATE: [string, string][] = [["open", "Open"], ["in_progress", "In Progress"], ["fixed", "Fixed - Waiting QC"], ["reopened", "Reopened"], ["verified", "Verified"], ["wontfix", "Won't Fix"]];
const SEVERITY: [string, string][] = [["low", "Low"], ["medium", "Medium"], ["high", "High"], ["critical", "Critical"]];
const KIND: [string, string][] = [["bug", "Bug"], ["issue", "Issue"], ["improvement", "Improvement"]];
const TONE: Record<string, string> = { open: "red", in_progress: "blue", fixed: "amber", reopened: "red", verified: "green", wontfix: "gray" };
const STRIPE: Record<string, string> = { open: "border-l-red-500", in_progress: "border-l-blue-500", fixed: "border-l-amber-500", reopened: "border-l-red-500", verified: "border-l-emerald", wontfix: "border-l-cool" };
const SEV_TONE: Record<string, string> = { low: "gray", medium: "blue", high: "amber", critical: "red" };
const stateName = toMap(STATE);

export const bugFields: FieldDef[] = [
  { name: "title", label: "Bug / Issue Title", type: "char", required: true, span: 2 },
  { name: "project_id", label: "Project", type: "m2o", relation: "otm.project", required: true },
  { name: "module_id", label: "Module", type: "m2o", relation: "otm.project.module" },
  { name: "kind", label: "Type", type: "select", options: KIND, required: true },
  { name: "severity", label: "Severity", type: "select", options: SEVERITY, required: true },
  { name: "assigned_to", label: "Assign to Developer", type: "m2o", relation: "res.users" },
  { name: "description", label: "What is wrong? (steps to reproduce)", type: "text", span: 2 },
];

type Act = { label: string; method: string; variant: "primary" | "outline"; note?: "optional" | "required"; who: "dev" | "qc" };
function actions(state: string): Act[] {
  switch (state) {
    case "open": case "reopened": return [{ label: "Start Fixing", method: "action_start", variant: "primary", who: "dev" }, { label: "Mark Fixed", method: "action_mark_fixed", variant: "outline", note: "optional", who: "dev" }, { label: "Won't Fix", method: "action_wontfix", variant: "outline", note: "optional", who: "qc" }];
    case "in_progress": return [{ label: "Mark Fixed", method: "action_mark_fixed", variant: "primary", note: "optional", who: "dev" }];
    case "fixed": return [{ label: "Verify Fix", method: "action_verify", variant: "primary", note: "optional", who: "qc" }, { label: "Reopen", method: "action_reopen", variant: "outline", note: "required", who: "qc" }];
    case "verified": case "wontfix": return [{ label: "Reopen", method: "action_reopen", variant: "outline", note: "required", who: "qc" }];
    default: return [];
  }
}

export function BugBoard({ projectId }: { projectId?: number }) {
  const me = useMe();
  const [bugs, setBugs] = useState<any[] | null>(null);
  const [err, setErr] = useState("");
  const [filter, setFilter] = useState("open");
  const [create, setCreate] = useState(false);
  const [view, setView] = useState<number | null>(null);
  const [ask, setAsk] = useState<{ id: number; act: Act } | null>(null);
  const [note, setNote] = useState("");
  const isQc = !!(me.groups.admin || me.groups.project_manager || me.groups.qc);
  const isDev = !!(me.groups.admin || me.groups.project_manager || me.groups.developer || me.groups.qc);
  const load = useCallback(() => {
    const d: any[] = projectId ? [["project_id", "=", projectId]] : [];
    searchRead("otm.project.bug", d, ["reference", "title", "project_id", "module_id", "kind", "severity", "state", "assigned_to", "reported_by", "is_open", "create_date"], 0, 200, "id desc")
      .then((r) => setBugs(r.records)).catch((e) => setErr(errMsg(e)));
  }, [projectId]);
  useEffect(() => { load(); }, [load]);
  async function run(id: number, a: Act, n = "") {
    setErr("");
    try { await callMethod("otm.project.bug", id, a.method, a.note ? [n] : []); setAsk(null); setNote(""); load(); } catch (e) { setErr(errMsg(e)); }
  }
  function click(id: number, a: Act) { if (a.note) { setAsk({ id, act: a }); setNote(""); } else run(id, a); }
  const allowed = (a: Act) => (a.who === "qc" ? isQc : isDev);
  const open = (bugs || []).filter((b) => b.is_open).length;
  const verified = (bugs || []).filter((b) => b.state === "verified").length;
  const total = (bugs || []).length;
  const shown = (bugs || []).filter((b) => (filter === "open" ? b.is_open : filter ? b.state === filter : true));
  const fields = bugFields.map((f) => (projectId && f.name === "project_id" ? { ...f, readonly: true } : f))
    .map((f) => (f.name === "module_id" && projectId ? { ...f, domain: [["project_id", "=", projectId]] } : f));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm text-navy/70">QC tester reports bugs here. Developers fix them, QC verifies.</div>
        {isQc && <Button size="sm" onClick={() => setCreate(true)}><Plus size={14} /> Report Bug</Button>}
      </div>
      {err && <Alert>{err}</Alert>}
      {!bugs ? <Spinner /> : (<>
        <Card className="p-3 space-y-2">
          <div className="flex items-center justify-between text-sm"><span className="font-semibold">{open === 0 ? (total ? "No open bugs - QC clear" : "No bugs reported yet") : `${open} open bug${open === 1 ? "" : "s"} to fix`}</span><span className="text-navy/60">{verified} of {total} verified</span></div>
          <div className="flex flex-wrap gap-2">
            {[["open", `Open ${open}`], ["", `All ${total}`], ...STATE.filter(([k]) => k !== "open").map(([k, l]) => [k, `${l} ${(bugs || []).filter((b) => b.state === k).length}`])].map(([k, l]) => (
              <button key={k} onClick={() => setFilter(k)} className={`rounded-full px-3 py-1 text-xs border ${filter === k ? "bg-emerald text-white border-emerald" : "border-cool bg-white"}`}>{l}</button>
            ))}
          </div>
        </Card>
        {shown.length === 0 && <Card className="p-4 text-sm text-navy/60">Nothing here.</Card>}
        <div className="grid gap-3 md:grid-cols-2">
          {shown.map((b) => (
            <Card key={b.id} className={`p-3 border-l-4 ${STRIPE[b.state]} space-y-2`}>
              <button className="text-left w-full" onClick={() => setView(b.id)}>
                <div className="flex items-start justify-between gap-2">
                  <div><div className="text-[11px] text-cool">{b.reference}{!projectId && ` - ${m2oName(b.project_id)}`}</div><div className="font-medium">{b.title}</div></div>
                  <Badge tone={TONE[b.state]}>{stateName[b.state]}</Badge>
                </div>
              </button>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Badge tone={SEV_TONE[b.severity]}>{toMap(SEVERITY)[b.severity]}</Badge><Badge tone="gray">{toMap(KIND)[b.kind]}</Badge>
                <span className="text-navy/60">Dev: {m2oName(b.assigned_to) || "Unassigned"}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {actions(b.state).filter(allowed).map((a) => <Button key={a.label} size="sm" variant={a.variant} onClick={() => click(b.id, a)}>{a.label}</Button>)}
              </div>
            </Card>
          ))}
        </div>
      </>)}
      <Modal open={create} onClose={() => setCreate(false)} title="Report Bug / Issue" wide>
        {create && <RecordForm model="otm.project.bug" fields={fields} defaults={projectId ? { project_id: [projectId, ""], kind: "bug", severity: "medium" } : { kind: "bug", severity: "medium" }}
          extra={projectId ? { project_id: projectId } : undefined} onCancel={() => setCreate(false)} onSaved={() => { setCreate(false); load(); }} />}
      </Modal>
      <Modal open={view !== null} onClose={() => setView(null)} title="Bug / Issue">{view !== null && <BugDetail id={view} />}</Modal>
      <Modal open={!!ask} onClose={() => setAsk(null)} title={ask?.act.label || ""}>
        {ask && (
          <div className="space-y-3">
            <div><Label>{ask.act.note === "required" ? "What is still wrong? (required)" : "Note (optional)"}</Label><Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></div>
            <div className="flex gap-2 justify-end"><Button variant="outline" onClick={() => setAsk(null)}>Cancel</Button><Button disabled={ask.act.note === "required" && !note.trim()} onClick={() => run(ask.id, ask.act, note)}>{ask.act.label}</Button></div>
          </div>
        )}
      </Modal>
    </div>
  );
}

function BugDetail({ id }: { id: number }) {
  const [b, setB] = useState<any>(null);
  useEffect(() => { readRec("otm.project.bug", id, ["reference", "title", "description", "project_id", "module_id", "kind", "severity", "state", "reported_by", "assigned_to", "fix_note", "qc_note", "create_date", "fixed_date", "verified_date"]).then(setB).catch(() => {}); }, [id]);
  if (!b) return <Spinner />;
  const R = ({ k, v }: { k: string; v: any }) => <div className="flex justify-between gap-3 py-1.5 border-b border-cool-light/60 text-sm"><span className="text-navy/60">{k}</span><span className="text-right">{v || "-"}</span></div>;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2"><span className="text-xs text-cool">{b.reference}</span><Badge tone={TONE[b.state]}>{stateName[b.state]}</Badge><Badge tone={SEV_TONE[b.severity]}>{toMap(SEVERITY)[b.severity]}</Badge></div>
      <div className="font-semibold text-lg">{b.title}</div>
      {b.description && <div className="text-sm whitespace-pre-wrap">{b.description}</div>}
      <div><R k="Project" v={m2oName(b.project_id)} /><R k="Module" v={m2oName(b.module_id)} /><R k="Reported by (QC)" v={m2oName(b.reported_by)} /><R k="Developer" v={m2oName(b.assigned_to)} />
        <R k="Reported" v={fmtDate(b.create_date)} /><R k="Fixed" v={fmtDate(b.fixed_date)} /><R k="Verified" v={fmtDate(b.verified_date)} /></div>
      {b.fix_note && <div className="rounded-lg bg-soft p-2 text-sm"><div className="text-[11px] text-navy/60">Developer note</div>{b.fix_note}</div>}
      {b.qc_note && <div className="rounded-lg bg-emerald-soft/60 p-2 text-sm"><div className="text-[11px] text-navy/60">QC note</div>{b.qc_note}</div>}
    </div>
  );
}

export function QcPanel({ p, isQc, onChanged }: { p: any; isQc: boolean; onChanged: () => void }) {
  const [note, setNote] = useState("");
  const [ask, setAsk] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function run(fn: () => Promise<any>) { if (busy) return; setBusy(true); setErr(""); try { await fn(); setAsk(false); setNote(""); onChanged(); } catch (e) { setErr(errMsg(e)); } setBusy(false); }
  const code = p.stage_code;
  return (
    <Card className="p-3 space-y-2">
      {err && <Alert>{err}</Alert>}
      {p.qc_approved_by && <div className="text-sm"><Badge tone="green">QC Approved</Badge> by {m2oName(p.qc_approved_by)} on {fmtDate(p.qc_approved_date)}{p.qc_note ? ` - ${p.qc_note}` : ""}</div>}
      {code === "qc_check" && isQc && (p.open_bug_count > 0
        ? <div className="text-sm text-amber-700">{p.open_bug_count} open bug(s) must be fixed and verified before QC can be approved.</div>
        : <div className="space-y-1"><div className="text-sm">{p.bug_count > 0 ? "All bugs are verified." : "No bugs found."} QC can be approved now.</div>
            <Button disabled={busy} onClick={() => setAsk(true)}>QC Approved - Move to Deployment</Button></div>)}
      {code === "dev_done" && isQc && <div className="space-y-1"><div className="text-sm">Development is done. Start QC testing.</div><Button disabled={busy} onClick={() => run(() => callMethod("otm.project", p.id, "action_move_stage", ["qc_check"]))}>Start QC Check</Button></div>}
      {!["qc_check", "dev_done"].includes(code) && !p.qc_approved_by && <div className="text-sm text-navy/60">QC starts after the project reaches Dev Done / QC Check (now: {m2oName(p.stage_id) || code}).</div>}
      <Modal open={ask} onClose={() => setAsk(false)} title="QC Approval">
        <div className="space-y-3">
          <div><Label>QC note (optional) - what was tested</Label><Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></div>
          <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setAsk(false)}>Cancel</Button>
            <Button disabled={busy} onClick={() => run(() => callMethod("otm.project", p.id, "action_qc_complete", [note]))}>Approve QC</Button></div>
        </div>
      </Modal>
    </Card>
  );
}
