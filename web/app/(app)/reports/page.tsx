"use client";
import { Download } from "lucide-react";
import { useEffect, useState } from "react";
import { Alert, Button, Card, Input, Label, PageHeader, Select, Spinner } from "@/components/ui";
import { callMethod, downloadBase64, errMsg, money } from "@/lib/api";

export default function Page() {
  const [list, setList] = useState<{ code: string; name: string }[]>([]);
  const [code, setCode] = useState("lead");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [data, setData] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const filters = () => ({ ...(from && { date_from: from }), ...(to && { date_to: to }) });
  useEffect(() => { callMethod("otm.report", false, "list_reports").then(setList).catch((e) => setErr(errMsg(e))); }, []);
  async function run() {
    setBusy(true); setErr("");
    try { setData(await callMethod("otm.report", false, "run", [code, filters()])); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  }
  async function exp(kind: "xlsx" | "pdf") {
    setErr("");
    try {
      const r = await callMethod("otm.report", false, kind === "xlsx" ? "export_xlsx" : "export_pdf", [code, filters()]);
      downloadBase64(r.filename, r.data, kind === "xlsx" ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "application/pdf");
    } catch (e) { setErr(errMsg(e)); }
  }
  return (
    <div className="space-y-4">
      <PageHeader title="Reports" />
      <Card className="p-3 grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
        <div className="md:col-span-2"><Label>Report</Label><Select value={code} onChange={(e) => setCode(e.target.value)}>{list.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}</Select></div>
        <div><Label>From</Label><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
        <div><Label>To</Label><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
        <Button onClick={run} disabled={busy}>Run Report</Button>
      </Card>
      {err && <Alert>{err}</Alert>}
      {busy && <Spinner />}
      {data && !busy && (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap justify-between items-center gap-2 p-3 border-b border-cool-light">
            <div><div className="font-semibold">{data.title}</div><div className="text-xs text-navy/60">{data.rows.length} rows</div></div>
            <div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => exp("pdf")}><Download size={14} /> PDF</Button><Button size="sm" onClick={() => exp("xlsx")}><Download size={14} /> Excel</Button></div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-soft text-xs uppercase text-navy/60"><tr>{data.columns.map((c: any) => <th key={c.key} className={`px-3 py-2 font-medium ${c.kind === "num" ? "text-right" : "text-left"}`}>{c.label}</th>)}</tr></thead>
              <tbody>{data.rows.map((r: any, i: number) => (
                <tr key={i} className="border-t border-cool-light">{data.columns.map((c: any) => <td key={c.key} className={`px-3 py-2 ${c.kind === "num" ? "text-right tabular-nums" : ""}`}>{c.kind === "num" && typeof r[c.key] === "number" ? r[c.key].toLocaleString("en-IN", { maximumFractionDigits: 2 }) : String(r[c.key] ?? "")}</td>)}</tr>
              ))}</tbody>
            </table>
            {data.rows.length === 0 && <div className="text-center text-sm text-cool py-8">No data for this filter.</div>}
          </div>
        </Card>
      )}
    </div>
  );
}
