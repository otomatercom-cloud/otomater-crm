"use client";
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createRec, errMsg, m2oId, nameSearch, readRec, searchRead, writeRec } from "@/lib/api";
import { Alert, Button, Input, Label, Select, Textarea } from "@/components/ui";
import { cn } from "@/lib/cn";

export type FieldDef = {
  name: string; label: string;
  type: "char" | "text" | "int" | "float" | "date" | "select" | "m2o" | "m2m" | "bool" | "email" | "tel";
  options?: [string, string][]; relation?: string; domain?: any[];
  required?: boolean; readonly?: boolean; span?: 1 | 2; placeholder?: string; quickCreate?: boolean;
};

export function M2OSelect({ relation, value, onChange, domain, disabled, placeholder, quickCreate }: {
  relation: string; value: any; onChange: (v: any) => void; domain?: any[]; disabled?: boolean; placeholder?: string; quickCreate?: boolean;
}) {
  const [opts, setOpts] = useState<[number, string][]>([]);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [fetched, setFetched] = useState("");
  const vid = Array.isArray(value) ? value[0] : 0;
  const needName = Array.isArray(value) && !value[1];
  useEffect(() => {
    if (!needName || !vid) { setFetched(""); return; }
    readRec(relation, vid, ["display_name"]).then((r) => setFetched(r.display_name || "")).catch(() => setFetched(""));
  }, [needName, vid, relation]);
  const label = Array.isArray(value) ? value[1] || fetched : "";
  const timer = useRef<any>(null);
  useEffect(() => {
    if (!open) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { nameSearch(relation, q, domain || []).then(setOpts).catch(() => setOpts([])); }, 200);
    return () => clearTimeout(timer.current);
  }, [q, open, relation, JSON.stringify(domain)]);
  return (
    <div className="relative">
      <Input disabled={disabled} value={open ? q : label} placeholder={placeholder || "Select..."}
        onFocus={() => { setOpen(true); setQ(""); }} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => setQ(e.target.value)} />
      {value && !disabled && (
        <button type="button" aria-label="Clear" className="absolute right-2 top-1/2 -translate-y-1/2 text-cool hover:text-navy" onMouseDown={(e) => { e.preventDefault(); onChange(false); }}><X size={14} /></button>
      )}
      {open && (
        <ul className="absolute z-30 mt-1 max-h-56 w-full overflow-auto rounded-lg border border-cool-light bg-white shadow-lg">
          {opts.length === 0 && !quickCreate && <li className="px-3 py-2 text-sm text-cool">No results</li>}
          {opts.map(([id, name]) => (
            <li key={id}><button type="button" className="w-full text-left px-3 py-2 text-sm hover:bg-soft"
              onMouseDown={(e) => { e.preventDefault(); onChange([id, name]); setOpen(false); }}>{name}</button></li>
          ))}
          {quickCreate && q.trim() && !opts.some(([, n]) => n.toLowerCase() === q.trim().toLowerCase()) && (
            <li><button type="button" className="w-full text-left px-3 py-2 text-sm font-medium text-emerald hover:bg-soft"
              onMouseDown={async (e) => { e.preventDefault(); try { const r = await createRec(relation, { name: q.trim() }); onChange([r.id, q.trim()]); setOpen(false); } catch { /* shown by caller on save */ } }}>+ Create &quot;{q.trim()}&quot;</button></li>
          )}
        </ul>
      )}
    </div>
  );
}

export function M2MSelect({ relation, value, onChange, domain, disabled }: {
  relation: string; value: [number, string][]; onChange: (v: [number, string][]) => void; domain?: any[]; disabled?: boolean;
}) {
  const [opts, setOpts] = useState<[number, string][]>([]);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => nameSearch(relation, q, domain || []).then(setOpts).catch(() => setOpts([])), 200);
    return () => clearTimeout(t);
  }, [q, open, relation, JSON.stringify(domain)]);
  const ids = new Set(value.map((v) => v[0]));
  return (
    <div className="relative">
      <div className="flex flex-wrap gap-1 mb-1">
        {value.map(([id, name]) => (
          <span key={id} className="inline-flex items-center gap-1 rounded-full bg-emerald-soft text-emerald-dark text-xs px-2 py-1">
            {name}
            {!disabled && <button type="button" aria-label={`Remove ${name}`} onClick={() => onChange(value.filter((v) => v[0] !== id))}><X size={12} /></button>}
          </span>
        ))}
      </div>
      {!disabled && (
        <>
          <Input value={q} placeholder="Add..." onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} onChange={(e) => setQ(e.target.value)} />
          {open && (
            <ul className="absolute z-30 mt-1 max-h-56 w-full overflow-auto rounded-lg border border-cool-light bg-white shadow-lg">
              {opts.filter((o) => !ids.has(o[0])).map(([id, name]) => (
                <li key={id}><button type="button" className="w-full text-left px-3 py-2 text-sm hover:bg-soft"
                  onMouseDown={(e) => { e.preventDefault(); onChange([...value, [id, name]]); setQ(""); }}>{name}</button></li>
              ))}
              {opts.filter((o) => !ids.has(o[0])).length === 0 && <li className="px-3 py-2 text-sm text-cool">No more options</li>}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

export function FieldInput({ f, value, onChange, disabled }: { f: FieldDef; value: any; onChange: (v: any) => void; disabled?: boolean }) {
  const ro = disabled || f.readonly;
  switch (f.type) {
    case "text": return <Textarea disabled={ro} value={value || ""} placeholder={f.placeholder} onChange={(e) => onChange(e.target.value)} />;
    case "int": case "float":
      return <Input type="number" inputMode="decimal" step={f.type === "int" ? 1 : "any"} disabled={ro} value={value ?? ""} onChange={(e) => onChange(e.target.value === "" ? 0 : Number(e.target.value))} />;
    case "date": return <Input type="date" disabled={ro} value={value || ""} onChange={(e) => onChange(e.target.value || false)} />;
    case "email": return <Input type="email" disabled={ro} value={value || ""} onChange={(e) => onChange(e.target.value)} />;
    case "tel": return <Input type="tel" inputMode="tel" disabled={ro} value={value || ""} onChange={(e) => onChange(e.target.value)} />;
    case "bool": return <input type="checkbox" className="h-5 w-5 accent-emerald" disabled={ro} checked={!!value} onChange={(e) => onChange(e.target.checked)} />;
    case "select":
      return (
        <Select disabled={ro} value={value || ""} onChange={(e) => onChange(e.target.value || false)}>
          <option value="">-</option>
          {f.options?.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </Select>
      );
    case "m2o": return <M2OSelect relation={f.relation!} domain={f.domain} disabled={ro} value={value} onChange={onChange} quickCreate={f.quickCreate} />;
    case "m2m": return <M2MSelect relation={f.relation!} domain={f.domain} disabled={ro} value={value || []} onChange={onChange} />;
    default: return <Input disabled={ro} value={value || ""} placeholder={f.placeholder} onChange={(e) => onChange(e.target.value)} />;
  }
}

export function FieldGrid({ fields, values, onChange, disabled }: { fields: FieldDef[]; values: any; onChange: (n: string, v: any) => void; disabled?: boolean }) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
      {fields.map((f) => (
        <div key={f.name} className={cn(f.span === 2 && "md:col-span-2")}>
          <Label>{f.label}{f.required && <span className="text-red-600"> *</span>}</Label>
          <FieldInput f={f} value={values[f.name]} onChange={(v) => onChange(f.name, v)} disabled={disabled} />
        </div>
      ))}
    </div>
  );
}

/** Convert read() output to editable form values, resolving many2many names. */
export async function loadValues(model: string, id: number, fields: FieldDef[]) {
  const rec = await readRec(model, id, ["id", ...fields.map((f) => f.name)]);
  const out: any = { id: rec.id };
  for (const f of fields) {
    if (f.type === "m2m") {
      const ids: number[] = rec[f.name] || [];
      out[f.name] = ids.length ? (await searchRead(f.relation!, [["id", "in", ids]], ["display_name"], 0, 200)).records.map((r: any) => [r.id, r.display_name]) : [];
    } else out[f.name] = rec[f.name];
  }
  return out;
}

export function toVals(values: any, fields: FieldDef[]) {
  const v: any = {};
  for (const f of fields) {
    if (f.readonly || !(f.name in values)) continue;
    const x = values[f.name];
    if (f.type === "m2o") v[f.name] = m2oId(x);
    else if (f.type === "m2m") v[f.name] = [[6, 0, (x || []).map((p: any) => p[0])]];
    else if (f.type === "char" || f.type === "text" || f.type === "email" || f.type === "tel") v[f.name] = x || false;
    else v[f.name] = x === undefined ? false : x;
  }
  return v;
}

export function RecordForm({ model, fields, id, defaults, extra, onSaved, onCancel, submitLabel }: {
  model: string; fields: FieldDef[]; id?: number; defaults?: any; extra?: any; onSaved?: (id: number) => void; onCancel?: () => void; submitLabel?: string;
}) {
  const [values, setValues] = useState<any>(defaults || {});
  const [loading, setLoading] = useState(!!id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (id) loadValues(model, id, fields).then(setValues).catch((e) => setError(errMsg(e))).finally(() => setLoading(false));
  }, [id, model]);
  async function save() {
    setBusy(true); setError("");
    try {
      const vals = { ...toVals(values, fields), ...(extra || {}) };
      let rid = id;
      if (id) await writeRec(model, id, vals);
      else rid = (await createRec(model, vals)).id;
      onSaved?.(rid!);
    } catch (e) { setError(errMsg(e)); } finally { setBusy(false); }
  }
  if (loading) return <div className="py-6 text-center text-sm text-cool">Loading...</div>;
  return (
    <div className="space-y-4">
      {error && <Alert>{error}</Alert>}
      <FieldGrid fields={fields} values={values} onChange={(n, v) => setValues((s: any) => ({ ...s, [n]: v }))} />
      <div className="flex justify-end gap-2">
        {onCancel && <Button variant="outline" onClick={onCancel}>Cancel</Button>}
        <Button onClick={save} disabled={busy}>{busy ? "Saving..." : submitLabel || "Save"}</Button>
      </div>
    </div>
  );
}
