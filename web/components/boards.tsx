"use client";
import { Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { FieldDef, RecordForm } from "@/components/fields";
import { useMe } from "@/components/shell";
import { Alert, Badge, Button, Card, Input, Modal, Progress, Select, Spinner } from "@/components/ui";
import { callMethod, errMsg, fmtDate, m2oName, readRec, searchRead, writeRec } from "@/lib/api";
import { moduleFields, taskFields } from "@/lib/entities";
import { MODULE_STATUS, PRIORITY, TASK_STATUS, toMap } from "@/lib/constants";

const projScope = (projectId?: number) => (projectId ? [["project_id", "=", projectId]] : []);

const STATUS_TONE: Record<string, string> = { todo: "gray", in_progress: "blue", review: "amber", done: "green", blocked: "red" };
const STRIPE: Record<string, string> = { todo: "border-l-cool", in_progress: "border-l-blue-500", review: "border-l-amber-500", done: "border-l-emerald", blocked: "border-l-red-500" };
const statusName = toMap(TASK_STATUS);

function dueInfo(t: any) {
  if (!t.deadline) return null;
  if (t.status === "done") return { text: `Due ${fmtDate(t.deadline)}`, tone: "text-navy/60" };
  const days = Math.round((new Date(String(t.deadline).slice(0, 10)).getTime() - new Date(new Date().toISOString().slice(0, 10)).getTime()) / 86400000);
  if (days < 0) return { text: `Overdue by ${-days} day${days === -1 ? "" : "s"}`, tone: "text-red-600 font-medium" };
  if (days === 0) return { text: "Due today", tone: "text-amber-700 font-medium" };
  return { text: `Due in ${days} day${days === 1 ? "" : "s"} (${fmtDate(t.deadline)})`, tone: days <= 2 ? "text-amber-700" : "text-navy/60" };
}

// Buttons offered for each status (label, new status, style)
function nextActions(status: string): [string, string, "primary" | "outline"][] {
  switch (status) {
    case "todo": return [["Start Work", "in_progress", "primary"]];
    case "in_progress": return [["Mark Complete", "done", "primary"], ["Send for Review", "review", "outline"], ["Blocked", "blocked", "outline"]];
    case "review": return [["Approve & Complete", "done", "primary"], ["Back to Work", "in_progress", "outline"]];
    case "blocked": return [["Unblock", "in_progress", "primary"]];
    case "done": return [["Reopen", "in_progress", "outline"]];
    default: return [];
  }
}

function TaskDetail({ id, canWrite, onChanged, onEdit }: { id: number; canWrite: boolean; onChanged: () => void; onEdit: () => void }) {
  const [t, setT] = useState<any>(null);
  const [err, setErr] = useState("");
  const load = useCallback(() => {
    readRec("otm.project.task", id, ["reference", "name", "project_id", "module_id", "user_id", "department_id", "priority", "status", "progress", "start_date", "deadline", "estimated_hours", "actual_hours", "is_late", "dependency_ids", "description"])
      .then(setT).catch((e) => setErr(errMsg(e)));
  }, [id]);
  useEffect(load, [load]);
  async function act(fn: () => Promise<any>) { setErr(""); try { await fn(); load(); onChanged(); } catch (e) { setErr(errMsg(e)); } }
  if (!t) return err ? <Alert>{err}</Alert> : <Spinner />;
  const due = dueInfo(t);
  const Row = ({ k, v }: { k: string; v: any }) => <div className="flex justify-between gap-3 py-1.5 border-b border-cool-light/60 text-sm"><span className="text-navy/60">{k}</span><span className="text-right">{v || "-"}</span></div>;
  return (
    <div className="space-y-4">
      {err && <Alert>{err}</Alert>}
      <div className="rounded-xl bg-gradient-to-r from-navy via-[#0c4448] to-emerald p-4 text-white">
        <div className="text-xs text-white/70">{t.reference} - {m2oName(t.project_id)}</div>
        <div className="text-lg font-semibold">{t.name}</div>
        <div className="mt-2 flex flex-wrap items-center gap-2"><Badge tone={STATUS_TONE[t.status]}>{statusName[t.status]}</Badge>{t.is_late && <Badge tone="red">Overdue</Badge>}<Badge tone={t.priority === "3" ? "red" : t.priority === "2" ? "amber" : "gray"}>{toMap(PRIORITY)[t.priority]}</Badge></div>
      </div>
      <div>
        <div className="flex items-center justify-between text-sm mb-1"><span className="font-medium">Progress</span><span className="font-semibold">{Math.round(t.progress)}%</span></div>
        <Progress value={t.progress} />
        {canWrite && t.status !== "done" && (
          <div className="mt-2 grid grid-cols-5 gap-2">
            {[0, 25, 50, 75, 100].map((n) => (
              <button key={n} className={`rounded-lg border py-2 text-sm ${Math.round(t.progress) === n ? "bg-emerald text-white border-emerald" : "border-cool bg-white"}`}
                onClick={() => act(() => (n === 100 ? callMethod("otm.project.task", id, "action_set_status", ["done"]) : writeRec("otm.project.task", id, { progress: n })))}>{n}%</button>
            ))}
          </div>
        )}
      </div>
      {canWrite && (
        <div className="flex flex-wrap gap-2">
          {nextActions(t.status).map(([label, st, variant]) => (
            <Button key={st} variant={variant} onClick={() => act(() => callMethod("otm.project.task", id, "action_set_status", [st]))}>{label}</Button>
          ))}
          <Button variant="outline" onClick={onEdit}>Edit Details</Button>
        </div>
      )}
      <div>
        <Row k="Assigned to" v={m2oName(t.user_id)} /><Row k="Module" v={m2oName(t.module_id)} /><Row k="Department" v={m2oName(t.department_id)} />
        <Row k="Start date" v={fmtDate(t.start_date)} /><Row k="Deadline" v={due ? <span className={due.tone}>{due.text}</span> : ""} />
        <Row k="Estimated / actual hours" v={`${t.estimated_hours || 0}h / ${t.actual_hours || 0}h`} /><Row k="Depends on" v={t.dependency_ids?.length ? `${t.dependency_ids.length} task(s)` : ""} />
      </div>
      {t.description && <div className="text-sm whitespace-pre-wrap text-navy/80">{t.description}</div>}
    </div>
  );
}

export function TaskBoard({ projectId }: { projectId?: number }) {
  const me = useMe();
  const [tasks, setTasks] = useState<any[] | null>(null);
  const [err, setErr] = useState("");
  const [edit, setEdit] = useState<number | "new" | null>(null);
  const [view, setView] = useState<number | null>(null);
  const [mine, setMine] = useState(false);
  const [filter, setFilter] = useState("");
  const canWrite = !!(me.groups.admin || me.groups.project_manager || me.groups.developer);
  const load = useCallback(() => {
    const d: any[] = [...projScope(projectId)];
    if (mine) d.push(["user_id", "=", me.id]);
    searchRead("otm.project.task", d, ["reference", "name", "project_id", "user_id", "deadline", "status", "progress", "priority", "is_late", "module_id"], 0, 200, "priority desc, deadline")
      .then((r) => setTasks(r.records)).catch((e) => setErr(errMsg(e)));
  }, [projectId, mine, me.id]);
  useEffect(() => { load(); }, [load]);
  async function setStatus(id: number, status: string) {
    setErr("");
    try { await callMethod("otm.project.task", id, "action_set_status", [status]); load(); } catch (e) { setErr(errMsg(e)); }
  }
  const fields: FieldDef[] = taskFields.map((f) => (projectId && f.name === "project_id" ? { ...f, readonly: true } : f))
    .map((f) => (f.name === "module_id" && projectId ? { ...f, domain: [["project_id", "=", projectId]] } : f))
    .map((f) => (f.name === "dependency_ids" && projectId ? { ...f, domain: [["project_id", "=", projectId]] } : f));
  const total = tasks?.length || 0;
  const done = tasks?.filter((t) => t.status === "done").length || 0;
  const late = tasks?.filter((t) => t.is_late).length || 0;
  const shown = (tasks || []).filter((t) => !filter || (filter === "late" ? t.is_late : t.status === filter));
  const count = (c: string) => (tasks || []).filter((t) => t.status === c).length;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2 justify-between items-center">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-emerald" checked={mine} onChange={(e) => setMine(e.target.checked)} /> My tasks only</label>
        {canWrite && <Button size="sm" onClick={() => setEdit("new")}><Plus size={14} /> Task</Button>}
      </div>
      {err && <Alert>{err}</Alert>}
      {!tasks ? <Spinner /> : (<>
        <Card className="p-3 space-y-2">
          <div className="flex items-center justify-between text-sm"><span className="font-semibold">{done} of {total} tasks completed</span><span className="text-navy/60">{total ? Math.round((done / total) * 100) : 0}%</span></div>
          <Progress value={total ? (done / total) * 100 : 0} />
          <div className="flex flex-wrap gap-2 pt-1">
            <button onClick={() => setFilter("")} className={`rounded-full px-3 py-1 text-xs border ${!filter ? "bg-navy text-white border-navy" : "border-cool bg-white"}`}>All {total}</button>
            {TASK_STATUS.map(([c, l]) => (
              <button key={c} onClick={() => setFilter(filter === c ? "" : c)} className={`rounded-full px-3 py-1 text-xs border ${filter === c ? "bg-emerald text-white border-emerald" : "border-cool bg-white"}`}>{l} {count(c)}</button>
            ))}
            {late > 0 && <button onClick={() => setFilter(filter === "late" ? "" : "late")} className={`rounded-full px-3 py-1 text-xs border ${filter === "late" ? "bg-red-600 text-white border-red-600" : "border-red-300 text-red-700 bg-white"}`}>Overdue {late}</button>}
          </div>
        </Card>
        {shown.length === 0 && <Card className="p-4 text-sm text-navy/60">No tasks here.</Card>}
        <div className="grid gap-3 md:grid-cols-2">
          {shown.map((t) => {
            const due = dueInfo(t);
            return (
              <Card key={t.id} className={`p-3 border-l-4 ${STRIPE[t.status]} space-y-2`}>
                <button className="text-left w-full" onClick={() => setView(t.id)}>
                  <div className="flex items-start justify-between gap-2">
                    <div><div className="text-[11px] text-cool">{t.reference}{!projectId && ` - ${m2oName(t.project_id)}`}</div><div className="font-medium">{t.name}</div></div>
                    <Badge tone={STATUS_TONE[t.status]}>{statusName[t.status]}</Badge>
                  </div>
                </button>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1"><span className="grid h-5 w-5 place-items-center rounded-full bg-emerald text-white text-[10px]">{(m2oName(t.user_id) || "?").slice(0, 1).toUpperCase()}</span>{m2oName(t.user_id) || "Unassigned"}</span>
                  <Badge tone={t.priority === "3" ? "red" : t.priority === "2" ? "amber" : "gray"}>{toMap(PRIORITY)[t.priority]}</Badge>
                  {due && <span className={due.tone}>{due.text}</span>}
                </div>
                <div className="flex items-center gap-2"><div className="flex-1"><Progress value={t.progress} /></div></div>
                {canWrite && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {nextActions(t.status).map(([label, st, variant]) => (
                      <Button key={st} size="sm" variant={variant} onClick={() => setStatus(t.id, st)}>{label}</Button>
                    ))}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      </>)}
      <Modal open={view !== null} onClose={() => setView(null)} title="Task" wide>
        {view !== null && <TaskDetail id={view} canWrite={canWrite} onChanged={load} onEdit={() => { setEdit(view); setView(null); }} />}
      </Modal>
      <Modal open={edit !== null} onClose={() => setEdit(null)} title={edit === "new" ? "New Task" : "Edit Task"} wide>
        {edit !== null && <RecordForm model="otm.project.task" fields={fields} id={edit === "new" ? undefined : edit}
          defaults={projectId ? { project_id: [projectId, ""], status: "todo", priority: "1", weight: 1, progress: 0 } : { status: "todo", priority: "1", weight: 1, progress: 0 }}
          extra={projectId && edit === "new" ? { project_id: projectId } : undefined}
          onCancel={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
      </Modal>
    </div>
  );
}

export function ModuleBoard({ projectId }: { projectId?: number }) {
  const me = useMe();
  const [mods, setMods] = useState<any[] | null>(null);
  const [err, setErr] = useState("");
  const [edit, setEdit] = useState<number | "new" | null>(null);
  const can = me.groups.admin || me.groups.project_manager;
  const load = useCallback(() => {
    searchRead("otm.project.module", projScope(projectId), ["name", "project_id", "developer_id", "status", "progress", "testing_status", "approval_status", "expected_end_date", "estimated_hours", "actual_hours", "task_count"], 0, 200, "project_id, sequence")
      .then((r) => setMods(r.records)).catch((e) => setErr(errMsg(e)));
  }, [projectId]);
  useEffect(() => { load(); }, [load]);
  const fields = moduleFields.map((f) => (projectId && f.name === "project_id" ? { ...f, readonly: true } : f));
  async function setStatus(id: number, s: string) {
    setErr("");
    try { await callMethod("otm.project.module", id, "action_set_status", [s]); load(); } catch (e) { setErr(errMsg(e)); }
  }
  const overall = mods && mods.length ? mods.reduce((a, m) => a + m.progress, 0) / mods.length : 0;
  return (
    <div className="space-y-3">
      <div className="flex justify-between items-center gap-3">
        <div className="flex-1 max-w-xs"><div className="text-xs text-navy/60 mb-1">Module-wise progress (average)</div><Progress value={overall} /></div>
        {can && <Button size="sm" onClick={() => setEdit("new")}><Plus size={14} /> Module</Button>}
      </div>
      {err && <Alert>{err}</Alert>}
      {!mods ? <Spinner /> : mods.length === 0 ? <p className="text-sm text-cool py-6 text-center">No modules yet.</p> : (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3">
          {mods.map((m) => (
            <Card key={m.id} className="p-3 space-y-2">
              <button className="text-left w-full" onClick={() => setEdit(m.id)}>
                <div className="font-medium">{m.name}</div>
                <div className="text-xs text-navy/60">{!projectId && `${m2oName(m.project_id)} - `}{m2oName(m.developer_id) || "No developer"}</div>
              </button>
              <Progress value={m.progress} />
              <div className="flex flex-wrap gap-1.5 text-xs">
                <Badge tone="blue">{toMap(MODULE_STATUS)[m.status]}</Badge>
                <Badge tone={m.testing_status === "passed" ? "green" : m.testing_status === "failed" ? "red" : "gray"}>Test: {m.testing_status.replace("_", " ")}</Badge>
                <Badge tone={m.approval_status === "approved" ? "green" : "gray"}>{m.approval_status}</Badge>
              </div>
              <div className="text-xs text-navy/60">{m.task_count} tasks - {m.actual_hours}/{m.estimated_hours} h</div>
              {(me.groups.admin || me.groups.project_manager || me.groups.developer) && (
                <Select className="text-xs" value={m.status} onChange={(e) => setStatus(m.id, e.target.value)}>{MODULE_STATUS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
              )}
              {can && m.status === "completed" && m.approval_status !== "approved" && (
                <Button size="sm" className="w-full" onClick={async () => { try { await callMethod("otm.project.module", m.id, "action_approve"); load(); } catch (e) { setErr(errMsg(e)); } }}>Approve</Button>
              )}
            </Card>
          ))}
        </div>
      )}
      <Modal open={edit !== null} onClose={() => setEdit(null)} title={edit === "new" ? "New Module" : "Edit Module"} wide>
        {edit !== null && <RecordForm model="otm.project.module" fields={fields} id={edit === "new" ? undefined : edit}
          defaults={projectId ? { project_id: [projectId, ""], status: "not_started", testing_status: "not_tested" } : { status: "not_started", testing_status: "not_tested" }}
          extra={projectId && edit === "new" ? { project_id: projectId } : undefined}
          onCancel={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
      </Modal>
    </div>
  );
}
