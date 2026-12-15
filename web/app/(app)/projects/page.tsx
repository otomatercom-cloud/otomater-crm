"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { DataList } from "@/components/datalist";
import { PageHeader, Select } from "@/components/ui";
import { PROJECT_STAGES, toMap } from "@/lib/constants";
import { useMe } from "@/components/shell";

export default function Page() {
  const router = useRouter();
  const me = useMe();
  const [stage, setStage] = useState("");
  return (
    <div>
      <PageHeader title="Projects" subtitle="Projects are created from accepted quotations" />
      <DataList model="otm.project" domain={stage ? [["stage_code", "=", stage]] : []} searchFields={["reference", "name", "partner_id"]} currency={me.currency}
        href={(r) => `/projects/${r.id}`} onRow={(r) => router.push(`/projects/${r.id}`)}
        extraFilters={<Select className="w-52" value={stage} onChange={(e) => setStage(e.target.value)}><option value="">All statuses</option>{PROJECT_STAGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>}
        columns={[{ key: "reference", label: "Reference" }, { key: "name", label: "Project" }, { key: "partner_id", label: "Customer", type: "m2o" },
          { key: "manager_id", label: "Manager", type: "m2o", mobile: false }, { key: "stage_code", label: "Status", type: "badge", selection: toMap(PROJECT_STAGES) },
          { key: "progress", label: "Progress", type: "progress" }, { key: "project_value", label: "Value", type: "money" },
          { key: "amount_received", label: "Received", type: "money" }, { key: "amount_pending", label: "Pending", type: "money" }]} />
    </div>
  );
}
