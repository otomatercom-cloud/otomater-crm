"use client";
import { PageHeader } from "@/components/ui";
import { DataList } from "@/components/datalist";

export default function Page() {
  return (
    <div>
      <PageHeader title="Customers" subtitle="Created automatically when a quotation is accepted" />
      <DataList model="res.partner" domain={[["otm_lead_ids", "!=", false]]} searchFields={["name", "email", "phone"]}
        columns={[{ key: "name", label: "Name" }, { key: "phone", label: "Phone" }, { key: "email", label: "Email" }, { key: "city", label: "City" }]} />
    </div>
  );
}
