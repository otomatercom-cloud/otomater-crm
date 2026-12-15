"use client";
import { PageHeader, Select } from "@/components/ui";
import { DataList } from "@/components/datalist";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { QSTATE, toMap } from "@/lib/constants";

export default function Page() {
  const router = useRouter();
  const [state, setState] = useState("");
  return (
    <div>
      <PageHeader title="Quotations" subtitle="Create quotations from a lead in 'Quotation Preparation' stage" />
      <DataList model="otm.quotation" domain={state ? [["state", "=", state]] : []} searchFields={["name", "customer_company", "customer_name"]}
        href={(r) => `/quotations/${r.id}`} onRow={(r) => router.push(`/quotations/${r.id}`)}
        extraFilters={<Select className="w-40" value={state} onChange={(e) => setState(e.target.value)}><option value="">All statuses</option>{QSTATE.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>}
        columns={[{ key: "name", label: "Number" }, { key: "customer_company", label: "Customer" }, { key: "customer_name", label: "Contact", mobile: false },
          { key: "quote_date", label: "Date", type: "date" }, { key: "validity_date", label: "Valid Until", type: "date", mobile: false },
          { key: "total", label: "Total", type: "money" }, { key: "state", label: "Status", type: "badge", selection: toMap(QSTATE) }]} />
    </div>
  );
}
