"use client";
import { Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { FieldDef, RecordForm } from "@/components/fields";
import { useMe } from "@/components/shell";
import { Alert, Badge, Button, Card, Input, Modal, Progress, Select, Spinner } from "@/components/ui";
import { callMethod, errMsg, fmtDate, m2oName, searchRead, writeRec } from "@/lib/api";
import { moduleFields, taskFields } from "@/lib/entities";
import { MODULE_STATUS, PRIORITY, TASK_STATUS, toMap } from "@/lib/constants";

const projScope = (projectId?: number) => (projectId ? [["project_id", "=", projectId]] : []);

export function TaskBoard({ projectId }: { projectId?: number }) {
  const me = useMe();
  const [tasks, setTasks] = useState<any[] | null>(null);
  const [err, setErr] = useState("");
  const [edit, setEdit] = useState<number | "new" | null>(null);
  const [mine, setMine] = useState(false);
  const canWrite = me.groups.admin || me.groups.project_manager || me.groups.developer;
  const canCreate = me.groups.admin || me.groups.project_manager || me.groups.developer;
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
  async function setProgress(id: number, progress: number) {
    setErr("");
    try { await writeRec("otm.project.task", id, { progress }); load(); } catch (e) { setErr(errMsg(e)); }
  }
  const fields: FieldDef[] = taskFields.map((f) => (projectId && f.name === "project_id" ? { ...f, readonly: true } : f))
    .map((f) => (f.name === "module_id" && projectId ? { ...f, domain: [["project_id", "=", projectId]] } : f))
    .map((f) => (f.name === "dependency_ids" && projectId ? { ...f, domain: [["project_id", "=", projectId]] } : f));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2 justify-between items-center">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-emerald" checked={mine} onChange={(e) => setMine(e.target.checked)} /> My tasks only</label>
        {canCreate && <Button size="sm" onClick={() => setEdit("new")}><Plus size={14} /> Task</Button>}
      </div>
      {err && <Alert>{err}</Alert>}
      {!tasks ? <Spinner /> : (
        <div className="flex gap-3 overflow-x-auto pb-3 snap-x">
          {TASK_STATUS.map(([code, label]) => {
            const items = tasks.filter((t) => t.status === code);
            return (
              <div key={code} className="w-72 shrink-0 snap-start">
                <div className="flex justify-between text-sm font-semibold mb-2 px-1"><span>{label}</span><span className="text-cool">{items.length}</span></div>
                <div className="space-y-2">
                  {items.map((t) => (
                    <Card key={t.id} className={`p-3 ${t.is_late ? "border-red-300" : ""}`}>
                      <button className="text-left w-full" onClick={() => setEdit(t.id)}>
                        <div className="text-[11px] text-cool">{t.reference}{!projectId && ` - ${m2oName(t.project_id)}`}</div>
                        <div className="font-medium text-sm">{t.name}</div>
                      </button>
                      <div className="text-xs text-navy/60 mt-1">{m2oName(t.user_id) || "Unassigned"}{t.deadline && ` - due ${fmtDate(t.deadline)}`}</div>
                      <div className="mt-2 flex items-center gap-2">
                        <Badge tone={t.priority === "3" ? "red" : t.priority === "2" ? "amber" : "gray"}>{toMap(PRIORITY)[t.priority]}</Badge>
                        {t.is_late && <Badge tone="red">Overdue</Badge>}
                      </div>
                      <div className="mt-2"><Progress value={t.progress} /></div>
                      {canWrite && (
                        <div className="mt-2 grid grid-cols-2 gap-2">
                          <Select className="text-xs" value={t.status} onChange={(e) => setStatus(t.id, e.target.value)}>{TASK_STATUS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
                          <Select className="text-xs" value={String(Math.round(t.progress / 10) * 10)} onChange={(e) => setProgress(t.id, Number(e.target.value))}>{[0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map((n) => <option key={n} value={n}>{n}%</option>)}</Select>
                        </div>
                      )}
                    </Card>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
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
