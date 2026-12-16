"use client";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { DataList, WIN_BORDER } from "@/components/datalist";
import { useMe } from "@/components/shell";
import { Alert, Badge, Button, Card, PageHeader, Select } from "@/components/ui";
import { errMsg, searchRead } from "@/lib/api";
import { leadCols } from "@/lib/entities";
import { QUALITY, toMap } from "@/lib/constants";

function Kanban() {
  const [stages, setStages] = useState<any[]>([]);
  const [leads, setLeads] = useState<any[]>([]);
  const [err, setErr] = useState("");
  useEffect(() => {
    Promise.all([
      searchRead("otm.pipeline.stage", [], ["name", "code"], 0, 50, "sequence"),
      searchRead("otm.lead", [], ["name", "contact_name", "company_name", "mobile", "quality", "stage_id"], 0, 200, "id desc"),
    ]).then(([s, l]) => { setStages(s.records); setLeads(l.records); }).catch((e) => setErr(errMsg(e)));
  }, []);
  const tone: any = { hot: "red", warm: "amber", cold: "blue", won: "green", lost: "gray" };
  return (
    <div className="space-y-2">
      {err && <Alert>{err}</Alert>}
      <div className="flex gap-3 overflow-x-auto pb-3 snap-x">
        {stages.map((s) => {
          const items = leads.filter((l) => l.stage_id?.[0] === s.id);
          return (
            <div key={s.id} className="w-72 shrink-0 snap-start">
              <div className="flex justify-between text-sm font-semibold mb-2 px-1"><span>{s.name}</span><span className="text-cool">{items.length}</span></div>
              <div className="space-y-2">
                {items.map((l) => (
                  <Link key={l.id} href={`/leads/${l.id}`} className="block">
                    <Card className="p-3 hover:border-emerald" style={l.quality === "won" ? WIN_BORDER : undefined}>
                      <div className="font-medium text-sm">{l.contact_name}</div>
                      <div className="text-xs text-navy/60">{l.company_name || l.mobile}</div>
                      <div className="mt-2 flex justify-between items-center"><Badge tone={tone[l.quality]}>{toMap(QUALITY)[l.quality] || l.quality}</Badge><span className="text-[11px] text-cool">{l.name}</span></div>
                    </Card>
                  </Link>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function LeadsPage() {
  const router = useRouter();
  const me = useMe();
  const [view, setView] = useState<"list" | "kanban">("list");
  const [quality, setQuality] = useState("");
  const canAdd = me.groups.admin || me.groups.sales_manager || me.groups.sales_exec;
  return (
    <div>
      <PageHeader title="Leads" actions={<>
        <Button variant="outline" onClick={() => setView(view === "list" ? "kanban" : "list")}>{view === "list" ? "Pipeline" : "List"}</Button>
        {canAdd && <Link href="/leads/new"><Button><Plus size={16} /> Add Lead</Button></Link>}
      </>} />
      {view === "kanban" ? <Kanban /> : (
        <DataList model="otm.lead" columns={leadCols} highlight={(r) => r.quality === "won"} domain={quality ? [["quality", "=", quality]] : []}
          searchFields={["name", "contact_name", "company_name", "mobile", "email"]} href={(r) => `/leads/${r.id}`} onRow={(r) => router.push(`/leads/${r.id}`)}
          extraFilters={<Select className="w-40" value={quality} onChange={(e) => setQuality(e.target.value)}><option value="">All qualities</option>{QUALITY.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>} />
      )}
    </div>
  );
}
