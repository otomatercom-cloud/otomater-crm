"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FieldGrid, toVals } from "@/components/fields";
import { Alert, Button, Card, PageHeader } from "@/components/ui";
import { callMethod, createRec, errMsg } from "@/lib/api";
import { leadFields } from "@/lib/entities";
import { useMe } from "@/components/shell";

export default function NewLead() {
  const router = useRouter();
  const me = useMe();
  const fields = leadFields();
  const [v, setV] = useState<any>({ user_id: [me.id, me.name], quality: "warm", commission_type: "percent", lead_date: new Date().toISOString().slice(0, 10) });
  const [dups, setDups] = useState<any[]>([]);
  const [confirm, setConfirm] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function checkDup() {
    if (!v.mobile) return;
    try { setDups(await callMethod("otm.lead", false, "find_duplicates", [v.mobile])); setConfirm(false); } catch { /* ignore */ }
  }
  async function save() {
    if (dups.length && !confirm) { setErr("A lead with this mobile number exists. Tick the confirmation to create another record."); return; }
    setBusy(true); setErr("");
    try {
      const r = await createRec("otm.lead", toVals(v, fields), confirm ? { otm_confirm_duplicate: true } : undefined);
      router.replace(`/leads/${r.id}`);
    } catch (e) {
      const m = errMsg(e);
      if (m.includes("DUPLICATE_MOBILE")) { await checkDup(); setErr("Duplicate mobile number - see existing lead below and confirm."); } else setErr(m);
    } finally { setBusy(false); }
  }
  return (
    <div className="max-w-3xl">
      <PageHeader title="Add Lead" />
      <Card className="p-4 space-y-4">
        {err && <Alert>{err}</Alert>}
        <div onBlurCapture={(e) => { if ((e.target as HTMLInputElement).type === "tel") checkDup(); }}>
          <FieldGrid fields={fields} values={v} onChange={(n, x) => setV((s: any) => ({ ...s, [n]: x }))} />
        </div>
        {dups.length > 0 && (
          <Alert tone="amber">
            <div className="font-medium mb-1">Existing lead(s) with this mobile number:</div>
            {dups.map((d) => (
              <div key={d.id} className="text-sm"><Link className="underline" href={`/leads/${d.id}`}>{d.name}</Link> - {d.contact_name} {d.company_name && `(${d.company_name})`} - {d.stage} - {d.salesperson}</div>
            ))}
            <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-emerald" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} /> I confirm creating another lead for this number</label>
          </Alert>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => router.back()}>Cancel</Button>
          <Button onClick={save} disabled={busy}>{busy ? "Saving..." : "Create Lead"}</Button>
        </div>
      </Card>
    </div>
  );
}
