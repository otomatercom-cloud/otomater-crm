"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { DataList } from "@/components/datalist";
import { useMe } from "@/components/shell";
import { Button, PageHeader, Select } from "@/components/ui";
import { milestoneCols, txCols } from "@/lib/entities";

export default function Page() {
  const me = useMe();
  const router = useRouter();
  const [tab, setTab] = useState<"ms" | "tx">("ms");
  const [status, setStatus] = useState("");
  return (
    <div>
      <PageHeader title="Payments" subtitle="Record payments from the project page" actions={<>
        <Button variant={tab === "ms" ? "primary" : "outline"} onClick={() => setTab("ms")}>Milestones</Button>
        <Button variant={tab === "tx" ? "primary" : "outline"} onClick={() => setTab("tx")}>Payment History</Button>
      </>} />
      {tab === "ms" ? (
        <DataList model="otm.payment.milestone" columns={milestoneCols} currency={me.currency} domain={status ? [["payment_status", "=", status]] : []} searchFields={["name", "project_id"]}
          onRow={(r) => router.push(`/projects/${r.project_id[0]}`)}
          extraFilters={<Select className="w-44" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option><option value="pending">Pending</option><option value="partial">Partially Paid</option><option value="paid">Paid</option><option value="overdue">Overdue</option></Select>} />
      ) : <DataList model="otm.payment.transaction" columns={txCols} currency={me.currency} searchFields={["reference"]} order="date desc, id desc" />}
    </div>
  );
}
